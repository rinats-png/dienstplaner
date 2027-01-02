/* ==========================================================================
   AUSFALLKETTE-TAKT — Persistente Orchestrierung & restart-fester Worker
   (P0-C, §§ 6.1–6.9)

   Keine reinen RAM-Timer (`setTimeout` für Fachfristen)! Jeder Wartezustand
   liegt persistent in der Ablage (`ausfallwarte:*`), jeder Ausführungsversuch
   wird vorher atomar über `setJSONWennNeu` beansprucht (`ausfallclaim:*`).
   Nach einem Prozess-Neustart setzt `ausfallNachfassen()` exakt dort fort.

   Ablage-Schlüssel:
     ausfallkette:<raum>:<mandantId>:<ketteId>            (Zustand + Verlauf)
     ausfallwarte:<raum>:<mandantId>:<ketteId>            (nächste fällige Aktion)
     ausfallclaim:<raum>:<mandantId>:<ketteId>:<version>  (atomarer Claim, link/EEXIST)
     ausfallmeta:<raum>:<mandantId>:letzte-anfrage        (faire FIFO-Rotation, 0 Ablehnungs-Score!)
   ========================================================================== */

import { randomBytes } from "node:crypto";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre, journalSchluessel } from "./bestand.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { besetzung, personTag } from "./engine/plan.mjs";
import { folgeHinderung, hindernisBefunde, stufeRang } from "./engine/einsatz.mjs";
import { ruheZuNachbarn } from "./engine/ersatzfakten.mjs";
import { nachtraegeAmRand } from "./berichtigung-rand.mjs";
import { neuesVorgabenBudget } from "./vorgabenwirkung.mjs";
import { offenePersonenAm } from "./klaerung.mjs";
import { tagGueltig } from "./paketstand.mjs";
import { fachlich, eigenerBetrieb } from "./plan-veroeffentlichen.mjs";
import { systemAngebotsmarke, istSystemAngebot } from "./einsatzangebot.mjs";
import { darf, eigeneEinheit, einheitAm, schichtBereich } from "./rechte.mjs";
import { servermitteilung } from "./mitteilungen.mjs";
import { zustellen, statusSchluessel as zustellStatusSchluessel, warteSchluessel as zustellWarteSchluessel } from "./versand.mjs";
import { qaModusAktiv } from "./qa-raum.mjs";
import { vertragLaufendFuerHintergrund } from "./vertragsstatus-ablage.mjs";
import {
  AUSFALLKETTE_AN,
  AUSFALLKETTE_ZUSTAENDE as Z,
  ENDZUSTAENDE,
  ERLAUBTE_UEBERGAENGE,
  MAX_OFFENE_KETTEN_MANDANT,
  SYSTEM_AKTEUR_VON,
  ausfallketteKonfig,
  istAusfallketteAktiv,
  ketteImBereich,
  systemAkteurFuer,
  zustandWechseln,
  bestimmeDringlichkeit,
  berechneFristBis,
  waehleRundenGroesse,
  berechneKandidatenRangliste,
  kandidatPasstZurEinheit,
  baueNeutraleAnfrageMitteilung,
  berechneEskalationsAlternativen,
  ketteAnlegen,
  ketteSteuern,
  lueckeSchluessel,
} from "./ausfallkette.mjs";

export const AUSFALL_CLAIM_FRIST_MS = 2 * 60 * 1000;
export const AUSFALL_CLAIM_MAX_ALTER_MS = 24 * 3600 * 1000;
export const AUSFALL_WARTE_MAX_VERSUCHE = 5;
export const AUSFALL_FEHLER_BACKOFF_MS = 60 * 1000;
const AUSFALL_FEHLER_BACKOFF_MAX_MS = 15 * 60 * 1000;
export const AUSFALL_LANGSAM_BACKOFF_MS = [
  60 * 60 * 1000,       // Versuch 5 -> +1h
  2 * 60 * 60 * 1000,   // Versuch 6 -> +2h
  6 * 60 * 60 * 1000,   // Versuch 7 -> +6h
  15 * 60 * 60 * 1000,  // Versuch 8 -> +15h (~24h15m insgesamt vor endgültigem Aussetzen)
];
export const AUSFALL_WARTE_ENDGUELTIG_MAX_VERSUCHE = AUSFALL_WARTE_MAX_VERSUCHE + AUSFALL_LANGSAM_BACKOFF_MS.length;

export const ketteSchluessel = (raum, mandantId, ketteId) => `ausfallkette:${raum}:${mandantId}:${ketteId}`;
export const kettePraefix = (raum, mandantId) => `ausfallkette:${raum}:${mandantId}:`;
export const warteSchluessel = (raum, mandantId, ketteId) => `ausfallwarte:${raum}:${mandantId}:${ketteId}`;
export const claimSchluessel = (raum, mandantId, ketteId, version) => `ausfallclaim:${raum}:${mandantId}:${ketteId}:${version}`;
export const claimPraefix = (raum, mandantId, ketteId) => `ausfallclaim:${raum}:${mandantId}:${ketteId}:`;
export const rotationSchluessel = (raum, mandantId) => `ausfallmeta:${raum}:${mandantId}:letzte-anfrage`;

/** Bereinigt überholte oder zu einer beendeten Kette gehörende `ausfallclaim:*`-Schlüssel (C-11). */
async function bereinigeKettenClaims(store, raum, mandantId, ketteId, aktuelleVersion, istEndzustand = false) {
  const keys = await listeKeys(store, claimPraefix(raum, mandantId, ketteId));
  let geloescht = 0;
  for (const ck of keys) {
    if (istEndzustand) {
      await loeschSchluessel(store, ck);
      geloescht++;
      continue;
    }
    const ver = Number(ck.slice(ck.lastIndexOf(":") + 1));
    if (Number.isInteger(ver) && Number.isInteger(aktuelleVersion) && ver < aktuelleVersion) {
      await loeschSchluessel(store, ck);
      geloescht++;
    }
  }
  return geloescht;
}

/** Räumt verwaiste, überholte oder abgeschlossene `ausfallclaim:*`-Schlüssel speicherschonend auf (C-11). */
export async function bereinigeAusfallClaims(store, { jetzt = new Date(), maxAlterMs = AUSFALL_CLAIM_MAX_ALTER_MS, maxPruefungen = 200 } = {}) {
  const keys = await listeKeys(store, "ausfallclaim:");
  const jetztMs = jetzt.getTime();
  let geloescht = 0;
  let geprueft = 0;
  for (const ck of keys) {
    if (geprueft >= maxPruefungen) break;
    geprueft++;
    const teile = ck.split(":");
    if (teile.length !== 5) continue;
    const [, raum, mandantId, ketteId, verStr] = teile;
    const ver = Number(verStr);
    const kette = await liesJSON(store, ketteSchluessel(raum, mandantId, ketteId));
    if (kette) {
      if (ENDZUSTAENDE.has(kette.status) || (Number.isInteger(ver) && Number.isInteger(kette.version) && ver < kette.version)) {
        await loeschSchluessel(store, ck);
        geloescht++;
      }
      continue;
    }
    const claim = await liesJSON(store, ck);
    const cMs = claim && claim.claimedAt ? Date.parse(claim.claimedAt) : NaN;
    if (!Number.isFinite(cMs) || jetztMs - cMs >= maxAlterMs) {
      await loeschSchluessel(store, ck);
      geloescht++;
    }
  }
  return geloescht;
}

/** Status für verpflichtende neutrale Planungsbenachrichtigungen (§ 3 D-01 / W12). */
const PLANUNG_STATUS_TEXTE = Object.freeze({
  [Z.ESKALIERT]: {
    titel: "Nachbesetzung eskaliert",
    text: (d, n) => `Für ${d} (${n}) wurden keine weiteren geeigneten Kandidaten gefunden. Bitte manuell prüfen.`,
  },
  [Z.KONFLIKT_MANUELL]: {
    titel: "Nachbesetzung: Prüfung nötig",
    text: (d, n) => `Für ${d} (${n}) liegt ein Regelhinweis vor. Bitte manuell entscheiden.`,
  },
  [Z.ABGEBROCHEN]: {
    titel: "Nachbesetzung abgebrochen",
    text: (d, n) => `Die automatische Nachbesetzung für ${d} (${n}) wurde abgebrochen.`,
  },
  [Z.GELOEST_EXTERN]: {
    titel: "Nachbesetzung geschlossen",
    text: (d, n) => `Die offene Lücke am ${d} (${n}) ist anderweitig geschlossen.`,
  },
});

/**
 * Erzeugt neutrale Server-Mitteilungen (Mail + Push via `art: "einspringen"`, reservierte Kennung `n-ausfall-status-…`)
 * an aktive `plan.edit.*`-Rollen bei `ESKALIERT`, `KONFLIKT_MANUELL`, `ABGEBROCHEN`, `GELOEST_EXTERN`.
 * Enthält weder `ausfallPersonId` noch Gesundheits-/Krankheitsangaben.
 */
export function bauePlanungStatusMitteilungen(m, kette, heute) {
  const vorlage = kette && PLANUNG_STATUS_TEXTE[kette.status];
  if (!istObj(m) || !vorlage) return { mandant: m, ids: [] };
  const alt = Array.isArray(m.nachrichten) ? m.nachrichten : [];
  const altIds = new Set();
  for (const n of alt) if (istObj(n) && typeof n.id === "string") altIds.add(n.id);
  const d = (Array.isArray(m.dienstarten) ? m.dienstarten : []).find((x) => gleich(x.id, kette.dienstId));
  const dienstName = d && typeof d.name === "string" && d.name ? d.name : String(kette.dienstId || "Dienst");
  const datumDe = typeof kette.datum === "string" && kette.datum.length >= 10
    ? `${kette.datum.slice(8, 10)}.${kette.datum.slice(5, 7)}.`
    : String(kette.datum || "");
  const zielEinheit = kette.einheitId && kette.einheitId !== "ALLE" ? String(kette.einheitId) : null;
  const neu = [];
  const ids = [];
  for (const p of (Array.isArray(m.personen) ? m.personen : [])) {
    if (!istObj(p) || typeof p.rolle !== "string") continue;
    const voll = darf(p.rolle, "plan.edit.all");
    const unit = !voll && darf(p.rolle, "plan.edit.unit");
    if (!voll && !unit) continue;
    if (!aktivePerson(m, p.id, heute)) continue;
    if (unit) {
      const pe = eigeneEinheit(m, p);
      if (!pe || !zielEinheit || String(pe) !== zielEinheit) continue;
    }
    const id = `n-ausfall-status-${kette.id}-${kette.status}-${kette.version ?? 0}-${p.id}`;
    if (altIds.has(id)) continue;
    neu.push(servermitteilung({
      id,
      personId: String(p.id),
      art: "einspringen",
      titel: vorlage.titel,
      text: vorlage.text(datumDe, dienstName),
      ziel: "plan",
      quelle: { art: "ausfallkette-status", ketteId: kette.id, status: kette.status },
    }));
    ids.push(id);
  }
  return ids.length ? { mandant: { ...m, nachrichten: [...neu, ...alt] }, ids } : { mandant: m, ids: [] };
}

/** Persistiert neutrale Status-Mitteilungen an aktive `plan.edit.*`-Rollen und löst Mail/Push über `versand.mjs` aus. */
export async function ausfallStatusPlanungBenachrichtigen(store, {
  raum, mandantId, kette, jetzt = new Date(), masterAn = AUSFALLKETTE_AN, versandAktiv = false,
}) {
  if (!store || !raum || !mandantId || !kette || !PLANUNG_STATUS_TEXTE[kette.status]) return { ids: [] };
  const heute = betriebstag(jetzt);
  const am = jetzt.toISOString();
  const ergebnis = await unterRaumsperre(String(raum), async () => {
    const mit = await bestandLesenStreng(store, String(raum));
    const m = (mit.bestand.mandanten || []).find((x) => gleich(x.id, mandantId));
    if (!m || !istAusfallketteAktiv(m, masterAn)) return { ids: [], bestand: null, m: null };
    const mt = bauePlanungStatusMitteilungen(m, kette, heute);
    if (!mt.ids.length) return { ids: [], bestand: null, m: null };
    const neuBestand = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? mt.mandant : x)) };
    if (!pruefeGestalt(neuBestand, { vorher: mit.bestand }).ok) return { ids: [], bestand: null, m: null };
    const angelegte = [];
    const nutzeVersand = versandAktiv === true && !qaModusAktiv();
    if (nutzeVersand) {
      for (const nid of mt.ids) {
        for (const kanal of ["push", "mail"]) {
          const zk = zustellWarteSchluessel(raum, m.id, nid, kanal);
          angelegte.push(zk);
          await schreibJSON(store, zk, { raum: String(raum), mandantId: String(m.id), nid, kanal, naechster: am });
        }
      }
    }
    const erg = await bestandSchreiben(store, String(raum), neuBestand, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
    if (!erg.ok) {
      for (const zk of angelegte) await loeschSchluessel(store, zk);
      return { ids: [], bestand: null, m: null };
    }
    return { ids: mt.ids, bestand: neuBestand, m: mt.mandant, nutzeVersand };
  });
  if (ergebnis.ids.length && ergebnis.nutzeVersand) {
    await zustellen(store, {
      raum: String(raum), bestand: ergebnis.bestand, m: ergebnis.m, ids: ergebnis.ids, jetzt: jetzt.getTime(),
      ausfallketteMaster: masterAn === true,
    }).catch(() => {});
  }
  return { ids: ergebnis.ids };
}

/** Ruft `opt.beiEskalation` und `opt.protokoll` sicher außerhalb der Raumsperre auf (kein Deadlock, keine Rohfehler). */
async function nachEreignisseMelden(opt, ereignisse, protokollZeilen) {
  if (opt && typeof opt.protokoll === "function" && Array.isArray(protokollZeilen)) {
    for (const zeile of protokollZeilen) {
      await Promise.resolve(opt.protokoll(zeile)).catch(() => {});
    }
  }
  if (opt && typeof opt.beiEskalation === "function" && Array.isArray(ereignisse)) {
    for (const ev of ereignisse) {
      await Promise.resolve(opt.beiEskalation(ev.kette, ev.alt || null)).catch(() => {});
    }
  }
}

const protokollKurz = (aktion, kette, grund = null) =>
  `Ausfallkette ${aktion} · ${kette.id} · ${kette.status}${kette.datum ? ` · ${kette.datum}` : ""}${kette.dienstId ? `/${kette.dienstId}` : ""}${kette.einheitId && kette.einheitId !== "ALLE" ? ` (${kette.einheitId})` : ""}${grund ? ` · ${grund}` : ""}`;

/** Schließt eine Kette bei bereits geschlossener Lücke: rekonstruiert `BESETZT`, falls ein System-Angebot bereits `genehmigt` wurde (C-13). */
async function schliesseWennLueckeZu({ store, raum, mandantId, kette, mit, m, jetzt, ereignisse = null, protokollZeilen = null }) {
  const genehmigte = (Array.isArray(m && m.anfragen) ? m.anfragen : [])
    .filter((a) => istSystemAngebot(a) && a.ketteId === kette.id && a.status === "genehmigt");
  const genehmigt = genehmigte[0] || null;
  const neuM = angeboteDerKetteSchliessen(m, kette.id, "anderweitig besetzt");
  if (neuM !== m) {
    const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
    const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
    if (!erg.ok) return null;
  }
  let zielKette;
  if (genehmigt && (kette.status === Z.ZUSAGE_NACHPRUEFUNG || (ERLAUBTE_UEBERGAENGE[kette.status] || []).includes(Z.ZUSAGE_NACHPRUEFUNG))) {
    const pruef = kette.status === Z.ZUSAGE_NACHPRUEFUNG
      ? kette
      : zustandWechseln(kette, Z.ZUSAGE_NACHPRUEFUNG, { jetzt, grund: "zusage_rekonstruiert" });
    const bisherListe = Array.isArray(kette.besetztDurchListe)
      ? kette.besetztDurchListe
      : (kette.besetztDurch ? [kette.besetztDurch] : []);
    const gesamtListe = [...new Set([...bisherListe, ...genehmigte.map((g) => String(g.personId))])];
    zielKette = zustandWechseln(pruef, Z.BESETZT, {
      jetzt,
      grund: "zugesagt_rekonstruiert",
      extra: {
        besetztDurch: String(genehmigt.personId),
        ...(gesamtListe.length > 1 ? { besetztDurchListe: gesamtListe } : {}),
        offeneAnfragen: [],
      },
    });
  } else {
    zielKette = zustandWechseln(kette, Z.GELOEST_EXTERN, { jetzt, grund: "luecke_geschlossen", extra: { offeneAnfragen: [] } });
    if (ereignisse) ereignisse.push({ kette: zielKette, alt: null });
  }
  await schreibJSON(store, ketteSchluessel(raum, mandantId, kette.id), zielKette);
  await loeschSchluessel(store, warteSchluessel(raum, mandantId, kette.id));
  await bereinigeKettenClaims(store, raum, mandantId, kette.id, zielKette.version, true);
  if (protokollZeilen) protokollZeilen.push(protokollKurz("uebergang", zielKette, genehmigt ? "zugesagt_rekonstruiert" : "luecke_geschlossen"));
  return zielKette;
}

const istObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const gleich = (a, b) => String(a) === String(b);

const KETTEN_LESEN_GLEICHZEITIG = 6;
/** Aktive Durchlauf-Caches von `ausfallNachfassen` (Einzelprozess-Annahme via `prozesssperre.mjs`, kein Cross-Instanz-Cache).
    Bei jedem Schreiben/Löschen unter `ausfallkette:*` synchron aktualisiert/verworfen und per monotonem `gen`-Zähler
    gegen veraltete In-Flight-Snapshots abgesichert. */
const aktiveKettenCaches = new Set();
const kettenCacheMandantKey = (raum, mandantId) => `${String(raum)}\u0000${String(mandantId)}`;
function kettenCacheAktualisieren(store, key, wert, geloescht = false) {
  if (aktiveKettenCaches.size === 0 || typeof key !== "string" || !key.startsWith("ausfallkette:")) return;
  const teile = key.split(":");
  for (const c of aktiveKettenCaches) {
    if (c.store !== store) continue;
    c.gen += 1;
    if (teile.length !== 4 || geloescht) {
      c.byMandant.clear();
      continue;
    }
    const m = c.byMandant.get(kettenCacheMandantKey(teile[1], teile[2]));
    if (!m) continue;
    if (istObj(wert) && typeof wert.id === "string") m.set(key, wert);
    else m.delete(key);
  }
}

async function liesJSON(store, key) {
  if (!store) return null;
  try {
    if (typeof store.get === "function") return await store.get(key, { type: "json" });
    if (typeof store.getJSON === "function") return await store.getJSON(key);
    return null;
  } catch { return null; }
}
async function schreibJSON(store, key, wert) {
  if (!store || typeof store.setJSON !== "function") throw new Error("Ablage unterstützt setJSON nicht.");
  try {
    await store.setJSON(key, wert);
  } catch (e) {
    kettenCacheAktualisieren(store, key, null, true);
    throw e;
  }
  kettenCacheAktualisieren(store, key, wert, false);
}
async function loeschSchluessel(store, key) {
  if (!store || typeof store.delete !== "function") return;
  try { await store.delete(key); } catch { /* bereits weg */ }
  kettenCacheAktualisieren(store, key, null, true);
}
async function listeKeys(store, prefix) {
  if (!store || typeof store.list !== "function") return [];
  const res = await store.list({ prefix });
  if (Array.isArray(res)) return res.map((x) => (typeof x === "string" ? x : x.key)).filter(Boolean);
  if (res && Array.isArray(res.blobs)) return res.blobs.map((b) => b.key).filter(Boolean);
  return [];
}

/** Lädt alle Ketten eines Betriebs aus der Ablage (begrenzt parallel; optional über den Durchlauf-Cache von `ausfallNachfassen`). */
export async function ladeBetriebsketten(store, raum, mandantId, kettenCache = null) {
  const rmKey = kettenCache ? kettenCacheMandantKey(raum, mandantId) : null;
  if (kettenCache && kettenCache.store === store && rmKey) {
    const cached = kettenCache.byMandant.get(rmKey);
    if (cached) return [...cached.values()];
  }
  const startGen = kettenCache && kettenCache.store === store ? kettenCache.gen : -1;
  const keys = await listeKeys(store, kettePraefix(raum, mandantId));
  const map = new Map();
  let naechster = 0;
  const arbeiter = async () => {
    while (naechster < keys.length) {
      const i = naechster++;
      const k = keys[i];
      const d = await liesJSON(store, k);
      if (istObj(d) && typeof d.id === "string") map.set(k, d);
    }
  };
  await Promise.all(Array.from({ length: Math.min(KETTEN_LESEN_GLEICHZEITIG, keys.length) }, arbeiter));
  if (kettenCache && kettenCache.store === store && rmKey && kettenCache.gen === startGen) {
    kettenCache.byMandant.set(rmKey, map);
  }
  return [...map.values()];
}

/** Lädt die FIFO-Anfragezeitpunkte je Person (niemals Krankheits- oder Ablehnungszähler!). */
async function ladeRotation(store, raum, mandantId) {
  const roh = await liesJSON(store, rotationSchluessel(raum, mandantId));
  return new Map(istObj(roh) ? Object.entries(roh).map(([k, v]) => [String(k), String(v)]) : []);
}

async function merkeRotation(store, raum, mandantId, personIds, zeitIso) {
  const alt = await liesJSON(store, rotationSchluessel(raum, mandantId));
  const neu = { ...(istObj(alt) ? alt : {}) };
  for (const pid of personIds) neu[String(pid)] = zeitIso;
  await schreibJSON(store, rotationSchluessel(raum, mandantId), neu);
}

/** Prüft, ob eine Lücke im aktuellen Bestand noch besteht (`diff < 0`). */
export function lueckeOffen(m, datum, dienstId) {
  const bes = besetzung(m, datum)[dienstId];
  return !!bes && !bes.bedarfOffen && Number.isFinite(bes.soll) && bes.soll > 0 && bes.diff < 0;
}

/** Liefert die IDs aller aktuell offenen System-Angebote einer Kette im Bestand. */
function offeneAnfrageIdsDerKette(m, ketteId) {
  return new Set((Array.isArray(m && m.anfragen) ? m.anfragen : [])
    .filter((a) => istSystemAngebot(a) && a.ketteId === ketteId && a.status === "offen")
    .map((a) => a.id));
}

/** Schließt ausgewählte (oder alle) offenen System-Angebote einer Kette im Bestand (rein). */
function angeboteDerKetteSchliessen(m, ketteId, antwortText, zielIds = null) {
  if (!Array.isArray(m.anfragen)) return m;
  let geaendert = false;
  const anfragen = m.anfragen.map((a) => {
    if (istSystemAngebot(a) && a.ketteId === ketteId && a.status === "offen" && (!zielIds || zielIds.has(a.id))) {
      geaendert = true;
      return { ...a, status: "abgelehnt", antwort: antwortText };
    }
    return a;
  });
  return geaendert ? { ...m, anfragen } : m;
}

/** Sammelt alle Personen, die in *anderen* offenen Ketten desselben Tags bereits angefragt sind. */
async function geblockteAmTag(store, raum, mandantId, datum, ausserKetteId, kettenCache = null) {
  const ketten = await ladeBetriebsketten(store, raum, mandantId, kettenCache);
  const block = new Set();
  for (const k of ketten) {
    if (k.id === ausserKetteId || ENDZUSTAENDE.has(k.status) || k.datum !== datum) continue;
    for (const oa of (k.offeneAnfragen || [])) {
      if (oa && oa.personId) block.add(String(oa.personId));
    }
  }
  return block;
}

/** Setzt den persistenten Warteauftrag atomar. */
async function warteSetzen(store, kette, faelligAtIso, grund, extra = {}) {
  await schreibJSON(store, warteSchluessel(kette.raum, kette.mandantId, kette.id), {
    raum: kette.raum,
    mandantId: kette.mandantId,
    ketteId: kette.id,
    faelligAt: faelligAtIso,
    erwarteteVersion: kette.version,
    grund,
    ...extra,
  });
}

/**
 * Stellt eine Ausfallketten-Anfrage persistent über `versand.mjs` zu (Push + E-Mail, nur neutraler Hinweis).
 * Fail-closed: ohne aktiven Master- und Betriebsschalter mit `freigabeRef` erfolgt kein Versand (C-05).
 */
export async function ausfallUeberVersandZustellen(store, { raum, mandantId, anfrageId, masterAn = AUSFALLKETTE_AN, jetzt = new Date() }) {
  const mit = await bestandLesenStreng(store, String(raum));
  const m = (mit.bestand.mandanten || []).find((x) => gleich(x.id, mandantId));
  if (!m || !istAusfallketteAktiv(m, masterAn)) return { ok: true, uebersprungen: true };
  const nid = `n-ausfall-${anfrageId}`;
  await zustellen(store, {
    raum: String(raum), bestand: mit.bestand, m, ids: [nid], jetzt: jetzt.getTime(),
    ausfallketteMaster: masterAn === true,
  });
  const pSt = await liesJSON(store, zustellStatusSchluessel(raum, m.id, nid, "push"));
  const mSt = await liesJSON(store, zustellStatusSchluessel(raum, m.id, nid, "mail"));
  const ENDGUELTIGE_UEBERSPRUNGEN_GRUENDE = new Set([
    "erloschen", "unzustellbar", "keinWeg", "aus", "unbestaetigt", "push-gesperrt", "testraum",
  ]);
  const istEndgueltigerFehler = (st) => !!st && (st.status === "gescheitert"
    || (st.status === "uebersprungen" && ENDGUELTIGE_UEBERSPRUNGEN_GRUENDE.has(st.grund)));
  const istLebend = (st) => !!st && (st.status === "gesendet" || st.status === "fehler" || st.status === "offen");
  if ((istEndgueltigerFehler(pSt) || istEndgueltigerFehler(mSt)) && !istLebend(pSt) && !istLebend(mSt)) {
    const endgGrund = (istEndgueltigerFehler(pSt) && pSt.grund)
      || (istEndgueltigerFehler(mSt) && mSt.grund)
      || "unzustellbar";
    return { ok: false, endgueltig: true, fehler: endgGrund };
  }
  return { ok: true };
}

/** Erzeugt einen an Raum/Betrieb gebundenen `sendePush`-Hook über `versand.mjs` (C-05). */
export function baueAusfallSendePush(store, { raum, mandantId, masterAn = AUSFALLKETTE_AN }) {
  return (p) => ausfallUeberVersandZustellen(store, { raum, mandantId, anfrageId: p.anfrageId, masterAn });
}

/** Benachrichtigt aktive Planungsrollen über eine angenommene System-Zusage (analog `planungMitteilen`, C-12). */
function planungMitteilenKette(m, a, ich, kette, heute) {
  const alt = Array.isArray(m.nachrichten) ? m.nachrichten : [];
  const altIds = new Set();
  for (const n of alt) if (istObj(n) && typeof n.id === "string") altIds.add(n.id);
  const d = (Array.isArray(m.dienstarten) ? m.dienstarten : []).find((x) => gleich(x.id, a.dienstId));
  const name = [ich.vorname, ich.nachname].filter((x) => typeof x === "string" && x).join(" ") || "Eine Person";
  const zielEinheit = kette && kette.einheitId && kette.einheitId !== "ALLE"
    ? String(kette.einheitId)
    : einheitAm(ich, a.von);
  const neu = [];
  const ids = [];
  for (const p of (Array.isArray(m.personen) ? m.personen : [])) {
    if (!istObj(p) || gleich(p.id, ich.id) || typeof p.rolle !== "string") continue;
    const voll = darf(p.rolle, "plan.edit.all");
    const unit = !voll && darf(p.rolle, "plan.edit.unit");
    if (!voll && !unit) continue;
    if (!aktivePerson(m, p.id, heute)) continue;
    if (unit) {
      const pe = eigeneEinheit(m, p);
      if (!pe || !zielEinheit || String(pe) !== String(zielEinheit)) continue;
    }
    const id = `n-einsatz-${a.id}-${p.id}`;
    if (altIds.has(id)) continue;
    neu.push(servermitteilung({
      id,
      personId: String(p.id),
      art: "einsatzZugesagt",
      titel: "Einsatz zugesagt",
      text: `${name} hat den Einsatz am ${a.von.slice(8, 10)}.${a.von.slice(5, 7)}. (${d && typeof d.name === "string" ? d.name : a.dienstId}) zugesagt.`,
      ziel: "plan",
      quelle: { art: "einsatzzusage", anfrage: a.id, ketteId: kette.id },
    }));
    ids.push(id);
  }
  return ids.length ? { mandant: { ...m, nachrichten: [...neu, ...alt] }, ids } : { mandant: m, ids: [] };
}

/** Bricht eine Kette bei Überschreitung der Tages-/Monatsgrenze sauber ab (C-07). */
async function ketteBeiGrenzeSchliessen({ store, raum, mandantId, kette, mit, m, heute, jetzt, ereignisse = null, protokollZeilen = null }) {
  const istVergangen = kette.datum < heute;
  const grundAbbruch = istVergangen ? "vergangen" : "monat_abgeschlossen";
  const neuM = angeboteDerKetteSchliessen(m, kette.id, istVergangen ? "Frist abgelaufen (vergangen)" : "Monat abgeschlossen");
  if (neuM !== m) {
    const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
    const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
    if (!erg.ok) throw new Error("Konflikt beim Schließen überholter Einsatzanfragen.");
  }
  const ziel = (ERLAUBTE_UEBERGAENGE[kette.status] || []).includes(Z.ABGEBROCHEN) ? Z.ABGEBROCHEN : Z.GELOEST_EXTERN;
  const zu = zustandWechseln(kette, ziel, { jetzt, grund: grundAbbruch, extra: { offeneAnfragen: [] } });
  await schreibJSON(store, ketteSchluessel(raum, mandantId, kette.id), zu);
  await loeschSchluessel(store, warteSchluessel(raum, mandantId, kette.id));
  if (ereignisse && PLANUNG_STATUS_TEXTE[zu.status]) ereignisse.push({ kette: zu, alt: null });
  if (protokollZeilen) protokollZeilen.push(protokollKurz("uebergang", zu, grundAbbruch));
  return zu;
}

/**
 * Erzeugt die nächste Anfragerunde einer Kette (sequenziell oder explizit freigegebenes notfall_parallel),
 * schreibt system-markierte Angebote + neutrale Mitteilungen unter `unterRaumsperre` mit `erwarteterStand`.
 * @param {{ store: any, raum: string, mandantId: string, kette: any, mit: any, m: any, konfig: any, jetzt: Date, opt?: Record<string, any>, ereignisse?: any[], protokollZeilen?: string[] }} args
 */
async function rundeAusfuehren({ store, raum, mandantId, kette, mit, m, konfig, jetzt, opt = {}, ereignisse = null, protokollZeilen = null }) {
  const heute = betriebstag(jetzt);
  if (kette.datum < heute || monatAbgeschlossen(m, kette.datum.slice(0, 7))) {
    const zu = await ketteBeiGrenzeSchliessen({ store, raum, mandantId, kette, mit, m, heute, jetzt, ereignisse, protokollZeilen });
    return { kette: zu, pushNachrichten: [] };
  }
  if (!lueckeOffen(m, kette.datum, kette.dienstId)) {
    const geschlossen = await schliesseWennLueckeZu({ store, raum, mandantId, kette, mit, m, jetzt, ereignisse, protokollZeilen });
    if (!geschlossen) return { kette, uebersprungen: true, konflikt: true, pushNachrichten: [] };
    return { kette: geschlossen, pushNachrichten: [] };
  }

  const da = (Array.isArray(m.dienstarten) ? m.dienstarten : []).find((x) => gleich(x.id, kette.dienstId));
  const personenMap = new Map((Array.isArray(m.personen) ? m.personen : []).filter(istObj).map((p) => [String(p.id), p]));
  const offeneKrank = new Set(offenePersonenAm(m, kette.datum).map(String));
  const geblocktTag = await geblockteAmTag(store, raum, mandantId, kette.datum, kette.id, opt && opt._kettenCache ? opt._kettenCache : null);
  const bereitsAngefragt = new Set((Array.isArray(m.anfragen) ? m.anfragen : [])
    .filter((a) => istSystemAngebot(a) && a.ketteId === kette.id && a.personId !== undefined && a.personId !== null)
    .map((a) => String(a.personId)));
  const vorgabenBudget = neuesVorgabenBudget();
  const nachtraege = nachtraegeAmRand();
  const rundenGroesse = waehleRundenGroesse(kette, konfig);
  const systemAkteur = systemAkteurFuer(raum, mandantId, konfig.freigabeRef);
  const am = jetzt.toISOString();
  const fristBis = berechneFristBis(kette.datum, da, kette.dringlichkeit, konfig, jetzt);

  let aktiveKette = kette;
  let kandidaten = [];
  let neueAnfragen = [];
  let neueNachrichten = [];
  let pushNachrichten = [];
  let offeneAnfragen = [];
  let rundenPersonen = [];

  // Live-Nachprüfung in Runde 2+: überspringt inzwischen kranke (RB-5), anderweitig eingeteilte,
  // in anderen Ketten angefragte, bereits gefragte, versetzte oder ruhezeitgesperrte Kandidaten.
  while (true) {
    kandidaten = (aktiveKette.rangliste || []).slice(aktiveKette.cursor, aktiveKette.cursor + rundenGroesse);
    if (kandidaten.length === 0) {
      const alt = berechneEskalationsAlternativen(m, aktiveKette.datum, aktiveKette.dienstId);
      const eskaliert = zustandWechseln(aktiveKette, Z.ESKALIERT, {
        jetzt,
        grund: "kandidaten_erschoepft",
        extra: { offeneAnfragen: [], eskalation: { zeit: am, grund: "kandidaten_erschoepft", alternativen: alt } },
      });
      await schreibJSON(store, ketteSchluessel(raum, mandantId, aktiveKette.id), eskaliert);
      await loeschSchluessel(store, warteSchluessel(raum, mandantId, aktiveKette.id));
      if (ereignisse) ereignisse.push({ kette: eskaliert, alt });
      if (protokollZeilen) protokollZeilen.push(protokollKurz("eskaliert", eskaliert, "kandidaten_erschoepft"));
      return { kette: eskaliert, pushNachrichten: [] };
    }

    neueAnfragen = [];
    neueNachrichten = [];
    pushNachrichten = [];
    offeneAnfragen = [];
    rundenPersonen = [];
    let nurInaktiv = true;

    for (const k of kandidaten) {
      const pid = String(k.personId);
      if (!aktivePerson(m, pid, heute)) continue;
      nurInaktiv = false;
      if (aktiveKette.ausfallPersonId && gleich(pid, aktiveKette.ausfallPersonId)) continue;
      if (bereitsAngefragt.has(pid) || offeneKrank.has(pid) || geblocktTag.has(pid)) continue;
      const p = personenMap.get(pid);
      if (!p) continue;
      if (aktiveKette.einheitId && aktiveKette.einheitId !== "ALLE" && !kandidatPasstZurEinheit(m, p, aktiveKette.datum, aktiveKette.einheitId)) continue;
      let eigenerDienst = null;
      try { eigenerDienst = personTag(m, p, aktiveKette.datum).dienstId || null; } catch { continue; }
      if (eigenerDienst) continue;
      if (da) {
        const befunde = hindernisBefunde(m, p, aktiveKette.datum, da, { vorgabenBudget, nachtraege });
        if (befunde.some((b) => stufeRang(b.stufe) >= 2)) continue;
        const rn = ruheZuNachbarn(m, p, aktiveKette.datum, da);
        if (rn.verletzt) continue;
        if (folgeHinderung(m, p, aktiveKette.datum, da)) continue;
      }

      const anfrageId = `ak-${randomBytes(5).toString("hex")}`;
      const marke = systemAngebotsmarke({ ketteId: aktiveKette.id, freigabeRef: systemAkteur.freigabeRef, am, fristBis });
      neueAnfragen.push({
        id: anfrageId,
        personId: k.personId,
        typ: "einsatz",
        status: "offen",
        erstellt: am,
        antwort: "",
        von: aktiveKette.datum,
        bis: aktiveKette.datum,
        dienstId: aktiveKette.dienstId,
        text: "Einsatzanfrage",
        ...marke,
      });
      const { nachricht, push } = baueNeutraleAnfrageMitteilung({ kette: aktiveKette, personId: k.personId, da, fristBis, anfrageId });
      neueNachrichten.push(nachricht);
      pushNachrichten.push({ personId: k.personId, anfrageId, ...push });
      offeneAnfragen.push({ anfrageId, personId: k.personId, fristBis });
      rundenPersonen.push(k.personId);
    }

    if (offeneAnfragen.length > 0) break;
    const vorgerueckt = { ...aktiveKette, cursor: aktiveKette.cursor + kandidaten.length };
    const weiter = zustandWechseln(vorgerueckt, Z.WEITERLEITUNG, {
      jetzt,
      grund: nurInaktiv ? "keine_aktive_person" : "kandidat_nicht_mehr_geeignet",
    });
    aktiveKette = zustandWechseln(weiter, Z.ANFRAGE_AUSSTEHEND, { jetzt, grund: "naechste_runde" });
  }
  kette = aktiveKette;

  const neuM = {
    ...m,
    anfragen: [...neueAnfragen, ...(Array.isArray(m.anfragen) ? m.anfragen : [])],
    nachrichten: [...neueNachrichten, ...(Array.isArray(m.nachrichten) ? m.nachrichten : [])],
  };
  const neuBestand = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
  if (!pruefeGestalt(neuBestand, { vorher: mit.bestand }).ok) {
    throw new Error("Bestandsgrenze beim Erstellen der Einsatzanfrage erreicht.");
  }

  const runde = {
    nr: (kette.runden || []).length + 1,
    modus: kette.modus,
    gestartetAm: am,
    fristBis,
    anfragen: offeneAnfragen,
  };
  const wartend = zustandWechseln(kette, Z.WARTET_ANTWORT, {
    jetzt,
    grund: `runde_${runde.nr}`,
    extra: {
      cursor: kette.cursor + kandidaten.length,
      runden: [...(kette.runden || []), runde],
      offeneAnfragen,
      fristBis,
    },
  });

  // C-08 (und C-05): Kette, Frist-Warteauftrag und ggf. `zustellwarte:*` VOR `bestandSchreiben` persistieren,
  // damit kein Absturz verwaiste offene System-Angebote ohne Ketten-Datensatz oder Timer hinterlässt.
  const kKey = ketteSchluessel(raum, mandantId, kette.id);
  const wKey = warteSchluessel(raum, mandantId, kette.id);
  const vorKette = await liesJSON(store, kKey);
  const vorWarte = await liesJSON(store, wKey);
  const angelegteZustellWarte = [];
  const masterAn = opt.an === undefined ? AUSFALLKETTE_AN : opt.an;
  const nutzeVersand = opt.versandAktiv === true && !qaModusAktiv() && istAusfallketteAktiv(m, masterAn);
  if (nutzeVersand) {
    for (const p of pushNachrichten) {
      const nid = `n-ausfall-${p.anfrageId}`;
      for (const kanal of ["push", "mail"]) {
        const zk = zustellWarteSchluessel(raum, mandantId, nid, kanal);
        angelegteZustellWarte.push(zk);
        await schreibJSON(store, zk, { raum: String(raum), mandantId: String(mandantId), nid, kanal, naechster: am });
      }
    }
  }
  await schreibJSON(store, kKey, wartend);
  await warteSetzen(store, wartend, fristBis, "frist");

  const rueckrollen = async () => {
    if (vorKette) await schreibJSON(store, kKey, vorKette).catch(() => {});
    else await loeschSchluessel(store, kKey);
    if (vorWarte) await schreibJSON(store, wKey, vorWarte).catch(() => {});
    else await loeschSchluessel(store, wKey);
    for (const zk of angelegteZustellWarte) await loeschSchluessel(store, zk);
  };

  let erg;
  try {
    erg = await bestandSchreiben(store, raum, neuBestand, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
  } catch (e) {
    /* Wurde das Schreibjournal (WAL) bereits angelegt oder ist es nicht prüfbar, darf der
       Zustands-/Warte-/Zustell-Sidecar NICHT zurückgerollt werden: Der nächste Zugriff spielt
       das Journal vorwärts ein (sonst Split-Brain: verwaiste Angebote ohne Kette/Timer). */
    let journalOffen = true;
    try {
      const j = await store.get(journalSchluessel(raum), { type: "json" });
      journalOffen = j !== null && j !== undefined;
    } catch {
      journalOffen = true;
    }
    if (!journalOffen) await rueckrollen();
    throw e;
  }
  if (!erg.ok) {
    await rueckrollen();
    return { kette: vorKette || kette, konflikt: true, uebersprungen: true, pushNachrichten: [] };
  }

  await merkeRotation(store, raum, mandantId, rundenPersonen, am);

  const sende = typeof opt.sendePush === "function"
    ? opt.sendePush
    : (nutzeVersand
      ? (p) => ausfallUeberVersandZustellen(store, { raum, mandantId, anfrageId: p.anfrageId, masterAn, jetzt })
      : null);

  if (sende) {
    const fehlgeschlagenIds = [];
    for (const p of pushNachrichten) {
      const z = await sende(p).catch(() => ({ ok: false, endgueltig: true, fehler: "push_ausnahme" }));
      if (z && z.ok === false && z.endgueltig === true) {
        fehlgeschlagenIds.push(p.anfrageId);
      }
    }
    if (fehlgeschlagenIds.length > 0) {
      // C-06: Zustellfehler immer `anfrageId`-bezogen vormerken, damit parallele Geschwister nicht abbrechen.
      await warteSetzen(store, wartend, jetzt.toISOString(), "zustellung", {
        anfrageId: fehlgeschlagenIds[0],
        ...(fehlgeschlagenIds.length > 1 ? { anfrageIds: fehlgeschlagenIds } : {}),
      });
    }
  } else if (qaModusAktiv()) {
    const { qaTestausgangVermerken } = await import("../funktionen/qa-testausgang.mjs");
    for (const p of pushNachrichten) {
      await qaTestausgangVermerken("benachrichtigung", {
        betreff: p.titel,
        empfaenger: String(p.personId),
        text: p.text,
        ziel: p.ziel,
        topic: p.topic,
        dringend: p.dringend,
        anfrageId: p.anfrageId,
        ketteId: kette.id,
      }, { store, raum, mandantId });
    }
  }
  if (protokollZeilen) protokollZeilen.push(protokollKurz("runde", wartend, `runde_${runde.nr}`));
  return { kette: wartend, pushNachrichten };
}

/**
 * Startet eine neue Ausfallkette (oder aktualisiert eine bestehende nicht-terminale für dieselbe Lücke).
 * striktes Opt-in: Ohne `masterAn === true` und Betriebs-Opt-in mit `freigabeRef` passiert nichts (null).
 * @param {{ store: any, raum: string, mandantId: string, datum: string, dienstId: string, einheitId?: string, ausloeser: string, ausfallPersonId?: any, jetzt?: Date, opt?: Record<string, any> }} args
 */
export async function ketteStartenOderAktualisieren({
  store, raum, mandantId, datum, dienstId, einheitId = "ALLE", ausloeser, ausfallPersonId = null,
  jetzt = new Date(), opt = {},
}) {
  const masterAn = opt.an === undefined ? AUSFALLKETTE_AN : opt.an;
  const ereignisse = [];
  const protokollZeilen = [];
  const ergebnis = await unterRaumsperre(String(raum), async () => {
    const mit = await bestandLesenStreng(store, String(raum));
    const m = (mit.bestand.mandanten || []).find((x) => gleich(x.id, mandantId));
    if (!m || !istAusfallketteAktiv(m, masterAn)) return null;
    const heute = betriebstag(jetzt);
    if (!tagGueltig(datum) || datum < heute || monatAbgeschlossen(m, datum.slice(0, 7))) return null;
    if (!lueckeOffen(m, datum, dienstId)) return null;

    const konfig = ausfallketteKonfig(m);
    const ausfallPerson = ausfallPersonId !== null && ausfallPersonId !== undefined
      ? (Array.isArray(m.personen) ? m.personen : []).find((p) => p && gleich(p.id, ausfallPersonId)) || null
      : null;
    const zielEinheit = einheitId && String(einheitId) !== "ALLE"
      ? String(einheitId)
      : ((ausfallPerson && (einheitAm(ausfallPerson, datum) || (!Array.isArray(ausfallPerson.zugehoerigkeit) && ausfallPerson.bereich ? String(ausfallPerson.bereich) : null))) || "ALLE");
    const schluessel = lueckeSchluessel(datum, dienstId, zielEinheit);
    const alleKetten = await ladeBetriebsketten(store, raum, mandantId);
    const bestehend = alleKetten.find((k) => k.schluessel === schluessel && !ENDZUSTAENDE.has(k.status));
    if (bestehend) {
      const bes = besetzung(m, datum)[dienstId];
      const aktualisiert = { ...bestehend, soll: bes.soll, fehlt: Math.abs(bes.diff), aktualisiertAm: jetzt.toISOString() };
      await schreibJSON(store, ketteSchluessel(raum, mandantId, aktualisiert.id), aktualisiert);
      protokollZeilen.push(protokollKurz("aktualisiert", aktualisiert, "bestehend"));
      return { kette: aktualisiert, neu: false };
    }
    const maxOffene = Number.isInteger(opt.maxOffeneKetten) && opt.maxOffeneKetten > 0
      ? opt.maxOffeneKetten
      : MAX_OFFENE_KETTEN_MANDANT;
    const offeneAnzahl = alleKetten.filter((k) => !ENDZUSTAENDE.has(k.status)).length;
    if (offeneAnzahl >= maxOffene) {
      protokollZeilen.push(protokollKurz(
        "gedeckelt",
        { id: "-", status: "UEBERSPRUNGEN", datum, dienstId, einheitId: zielEinheit },
        `offene_ketten_${offeneAnzahl}_limit_${maxOffene}`,
      ));
      return null;
    }

    const bes = besetzung(m, datum)[dienstId];
    const da = (Array.isArray(m.dienstarten) ? m.dienstarten : []).find((x) => gleich(x.id, dienstId));
    const dringlichkeit = bestimmeDringlichkeit(datum, da, jetzt);
    const ketteId = `ak-${randomBytes(5).toString("hex")}`;
    let kette = ketteAnlegen({
      id: ketteId, raum, mandantId, datum, dienstId, einheitId: zielEinheit,
      soll: bes.soll, fehlt: Math.abs(bes.diff), ausloeser, dringlichkeit,
      freigabeRef: konfig.freigabeRef, jetzt, ausfallPersonId,
    });
    if (opt.notfallParallel === true && konfig.notfallParallel) {
      kette.modus = "notfall_parallel";
    }

    const geblockt = await geblockteAmTag(store, raum, mandantId, datum, ketteId);
    const rotation = await ladeRotation(store, raum, mandantId);
    const rangliste = berechneKandidatenRangliste(m, datum, dienstId, {
      heute, ausfallPersonId, geblocktePersonen: geblockt, letzteAnfrageJePerson: rotation, einheitId: zielEinheit,
    });
    kette = zustandWechseln(kette, Z.KANDIDATEN_GEPRUEFT, { jetzt, grund: "eignung_und_ranking", extra: { rangliste } });
    if (rangliste.length === 0) {
      const alt = berechneEskalationsAlternativen(m, datum, dienstId);
      const eskaliert = zustandWechseln(kette, Z.ESKALIERT, {
        jetzt, grund: "keine_direkten_kandidaten",
        extra: { eskalation: { zeit: jetzt.toISOString(), grund: "keine_direkten_kandidaten", alternativen: alt } },
      });
      await schreibJSON(store, ketteSchluessel(raum, mandantId, kette.id), eskaliert);
      ereignisse.push({ kette: eskaliert, alt });
      protokollZeilen.push(protokollKurz("start", eskaliert, "keine_direkten_kandidaten"));
      return { kette: eskaliert, neu: true };
    }
    kette = zustandWechseln(kette, Z.ANFRAGE_AUSSTEHEND, { jetzt, grund: "erste_runde" });
    const erg = await rundeAusfuehren({ store, raum, mandantId, kette, mit, m, konfig, jetzt, opt, ereignisse, protokollZeilen });
    if (erg.konflikt) return null;
    protokollZeilen.unshift(protokollKurz("start", erg.kette, "gestartet"));
    return { kette: erg.kette, pushNachrichten: erg.pushNachrichten, neu: true };
  });
  await nachEreignisseMelden(opt, ereignisse, protokollZeilen);
  return ergebnis;
}

/**
 * Leitet eine offene Kette nach Ablehnung, Fristablauf, Zustellfehler oder hartem Konflikt weiter.
 * Schließt offene Angebote der aktuellen Runde (falls alle abgelaufen/überholt) und prüft zuerst,
 * ob die Lücke inzwischen extern geschlossen bzw. die Abwesenheit zurückgenommen wurde (Test L).
 * @param {{ store: any, raum: string, mandantId: string, ketteId: string, grund: string, anfrageId?: string | null, anfrageIds?: string[] | null, erwarteteVersion?: number | null, jetzt?: Date, opt?: Record<string, any> }} args
 * @returns {Promise<{ kette: any, uebersprungen?: boolean, veraltet?: boolean, schalterAus?: boolean, konflikt?: boolean, wartetAufRest?: boolean, pushNachrichten?: any[] }>}
 */
export async function ketteWeiterleiten({ store, raum, mandantId, ketteId, grund, anfrageId = null, anfrageIds = null, erwarteteVersion = null, jetzt = new Date(), opt = {} }) {
  const masterAn = opt.an === undefined ? AUSFALLKETTE_AN : opt.an;
  const ereignisse = [];
  const protokollZeilen = [];
  const ergebnis = await unterRaumsperre(String(raum), async () => {
    const kette = await liesJSON(store, ketteSchluessel(raum, mandantId, ketteId));
    if (!kette || ENDZUSTAENDE.has(kette.status) || kette.status === Z.PAUSIERT) return { kette, uebersprungen: true };
    if (erwarteteVersion !== null && kette.version !== erwarteteVersion) {
      return { kette, uebersprungen: true, veraltet: true };
    }
    const mit = await bestandLesenStreng(store, String(raum));
    const m = (mit.bestand.mandanten || []).find((x) => gleich(x.id, mandantId));
    if (!m || !istAusfallketteAktiv(m, masterAn)) return { kette, uebersprungen: true, schalterAus: true };
    if (!(await vertragLaufendFuerHintergrund(store, raum, mandantId, betriebstag(jetzt)))) {
      return { kette, uebersprungen: true, schalterAus: true };
    }
    const konfig = ausfallketteKonfig(m);

    // C-07: Nach Tages- oder Monatsgrenze keine Weiterleitung mehr für vergangene Tage / abgeschlossene Monate.
    const heute = betriebstag(jetzt);
    if (kette.datum < heute || monatAbgeschlossen(m, kette.datum.slice(0, 7))) {
      const zu = await ketteBeiGrenzeSchliessen({ store, raum, mandantId, kette, mit, m, heute, jetzt, ereignisse, protokollZeilen });
      return { kette: zu };
    }

    // Lücke geschlossen (z. B. Abwesenheit zurückgenommen, Test L, oder C-13: Zusage vor Crash persistiert).
    if (!lueckeOffen(m, kette.datum, kette.dienstId)) {
      const zu = await schliesseWennLueckeZu({ store, raum, mandantId, kette, mit, m, jetzt, ereignisse, protokollZeilen });
      if (!zu) return { kette, uebersprungen: true, konflikt: true };
      return { kette: zu };
    }

    // Bei notfall_parallel nur weiterleiten, wenn KEINE Anfrage dieser Runde mehr offen ist.
    const antwortText = grund === "frist" ? "Frist abgelaufen" : grund === "zustellung" ? "Nicht zustellbar" : "Abgelehnt";
    const zielListe = Array.isArray(anfrageIds) && anfrageIds.length > 0
      ? anfrageIds
      : (anfrageId ? [anfrageId] : null);
    const zielSet = zielListe ? new Set(zielListe) : null;

    if (grund === "frist") {
      const neuM = angeboteDerKetteSchliessen(m, kette.id, antwortText);
      if (neuM !== m) {
        const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
        const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
        if (!erg.ok) return { kette, uebersprungen: true, konflikt: true };
      }
    } else if (grund === "zustellung") {
      // C-06 / C-15: Nur die fehlgeschlagene(n) anfrageId(s) schließen; gesunde Parallel-Anfragen offen lassen.
      if (!zielSet && (kette.offeneAnfragen || []).length > 1) {
        if (kette.fristBis) await warteSetzen(store, kette, kette.fristBis, "frist");
        return { kette, wartetAufRest: true };
      }
      const neuM = angeboteDerKetteSchliessen(m, kette.id, antwortText, zielSet);
      if (neuM !== m) {
        const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
        const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
        if (!erg.ok) return { kette, uebersprungen: true, konflikt: true };
      }
      const offenIds = offeneAnfrageIdsDerKette(neuM, kette.id);
      const altOffen = Array.isArray(kette.offeneAnfragen) ? kette.offeneAnfragen : [];
      const verbleibend = altOffen.filter((oa) =>
        (!zielSet || !zielSet.has(oa.anfrageId)) && offenIds.has(oa.anfrageId));
      if (verbleibend.length > 0) {
        if (neuM === m && verbleibend.length === altOffen.length) {
          /* R61-1 / C-01: aktiven sofortigen Zustellungs-Warteauftrag schützen, sonst Frist-Timer sicherstellen. */
          const altWarte = await liesJSON(store, warteSchluessel(raum, mandantId, kette.id));
          const altFaelligMs = altWarte && altWarte.faelligAt ? Date.parse(altWarte.faelligAt) : NaN;
          const zustellungAktiv = istObj(altWarte) && altWarte.grund === "zustellung"
            && altWarte.erwarteteVersion === kette.version
            && Number.isFinite(altFaelligMs) && altFaelligMs <= jetzt.getTime();
          if (!zustellungAktiv && kette.fristBis) await warteSetzen(store, kette, kette.fristBis, "frist");
          return { kette, wartetAufRest: true };
        }
        const halb = { ...kette, offeneAnfragen: verbleibend, version: kette.version + 1, aktualisiertAm: jetzt.toISOString() };
        await schreibJSON(store, ketteSchluessel(raum, mandantId, kette.id), halb);
        if (halb.fristBis) await warteSetzen(store, halb, halb.fristBis, "frist");
        return { kette: halb, wartetAufRest: true };
      }
    } else if (grund === "ablehnung") {
      const offenIds = offeneAnfrageIdsDerKette(m, kette.id);
      const altOffen = Array.isArray(kette.offeneAnfragen) ? kette.offeneAnfragen : [];
      const verbleibend = altOffen.filter((oa) =>
        (!zielSet || !zielSet.has(oa.anfrageId)) && offenIds.has(oa.anfrageId));
      if (verbleibend.length > 0) {
        if (verbleibend.length === altOffen.length) {
          /* R61-1 / C-01: aktiven sofortigen Zustellungs-Warteauftrag schützen, sonst Frist-Timer zwingend wiederherstellen. */
          const altWarte = await liesJSON(store, warteSchluessel(raum, mandantId, kette.id));
          const altFaelligMs = altWarte && altWarte.faelligAt ? Date.parse(altWarte.faelligAt) : NaN;
          const zustellungAktiv = istObj(altWarte) && altWarte.grund === "zustellung"
            && altWarte.erwarteteVersion === kette.version
            && Number.isFinite(altFaelligMs) && altFaelligMs <= jetzt.getTime();
          if (!zustellungAktiv && kette.fristBis) await warteSetzen(store, kette, kette.fristBis, "frist");
          return { kette, wartetAufRest: true };
        }
        const halb = { ...kette, offeneAnfragen: verbleibend, version: kette.version + 1, aktualisiertAm: jetzt.toISOString() };
        await schreibJSON(store, ketteSchluessel(raum, mandantId, kette.id), halb);
        // C-01: Frist-Timer zwingend mit neuer Version wiederherstellen, sonst hängt die Kette dauerhaft.
        if (halb.fristBis) await warteSetzen(store, halb, halb.fristBis, "frist");
        return { kette: halb, wartetAufRest: true };
      }
      if (zielSet) {
        const neuM = angeboteDerKetteSchliessen(m, kette.id, antwortText, zielSet);
        if (neuM !== m) {
          const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
          const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
          if (!erg.ok) return { kette, uebersprungen: true, konflikt: true };
        }
      }
    } else {
      const neuM = angeboteDerKetteSchliessen(m, kette.id, "Weitergeleitet");
      if (neuM !== m) {
        const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
        const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
        if (!erg.ok) return { kette, uebersprungen: true, konflikt: true };
      }
    }

    const mitFrischemStand = await bestandLesenStreng(store, String(raum));
    const mFrisch = (mitFrischemStand.bestand.mandanten || []).find((x) => gleich(x.id, mandantId));
    const besFrisch = mFrisch ? besetzung(mFrisch, kette.datum)[kette.dienstId] : null;
    const fehltFrisch = besFrisch && Number.isFinite(besFrisch.diff) && besFrisch.diff < 0
      ? Math.abs(besFrisch.diff)
      : kette.fehlt;
    let weiter = zustandWechseln({ ...kette, fehlt: fehltFrisch, offeneAnfragen: [] }, Z.WEITERLEITUNG, { jetzt, grund });
    weiter = zustandWechseln(weiter, Z.ANFRAGE_AUSSTEHEND, { jetzt, grund: "naechste_runde" });
    return await rundeAusfuehren({ store, raum, mandantId, kette: weiter, mit: mitFrischemStand, m: mFrisch, konfig, jetzt, opt, ereignisse, protokollZeilen });
  });
  await nachEreignisseMelden(opt, ereignisse, protokollZeilen);
  return ergebnis;
}

const KENNUNG_RE = /^[A-Za-z0-9_.-]{1,64}$/;
/** Nur aktive persönliche Sitzungen dürfen auf System-Angebote antworten (nie Demo/Sicherung/Intelligence/Platzhalter). */
const sitzungKannAntworten = (s) => istObj(s) && s.demo !== true && s.nurSicherung !== true
  && s.intelligence !== true && s.platzhalter !== true
  && typeof s.rolle === "string" && typeof s.person === "string" && KENNUNG_RE.test(s.person);

/**
 * Atomare Annahme eines System-Angebots innerhalb einer Ausfallkette (Tests F, H, K!).
 * Unter `unterRaumsperre` + `erwarteterStand`: Live-Nachprüfung (Regeln, Ruhezeit, Nicht-Domino, Lücke offen).
 * Bei `notfall_parallel` und `fehlt === 1`: First-Commit-Wins — genau eine Zusage besetzt, Geschwister verfallen atomar.
 * Bei `fehlt > 1`: Geschwisterangebote bleiben offen und Kette läuft weiter, bis `!lueckeOffen` gilt (analog `schliesstLuecke`).
 * @param {{ store: any, sitzung: any, ketteId: string, anfrageId: string, jetzt?: Date, opt?: Record<string, any> }} args
 */
export async function angebotZusagenInKette({ store, sitzung, ketteId, anfrageId, jetzt = new Date(), opt = {} }) {
  if (!sitzungKannAntworten(sitzung)) return { status: 403, daten: { ok: false, code: "keine-berechtigung" } };
  const masterAn = opt.an === undefined ? AUSFALLKETTE_AN : opt.an;
  const raum = String(sitzung.bestand);
  const heute = betriebstag(jetzt);
  const ereignisse = [];
  const protokollZeilen = [];
  const ergebnis = await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, raum);
    const m = eigenerBetrieb(mit, sitzung);
    if (!m || !istAusfallketteAktiv(m, masterAn)) return { status: 404, daten: { ok: false, code: "angebot-unbekannt" } };
    const kette = await liesJSON(store, ketteSchluessel(raum, m.id, ketteId));
    if (!kette || ENDZUSTAENDE.has(kette.status)) return { status: 409, daten: { ok: false, code: "luecke-geschlossen" } };
    // C-02: Nur im Zustand WARTET_ANTWORT ist ein Übergang nach ZUSAGE_NACHPRUEFUNG erlaubt (kein 500 bei Race/Pause/Konflikt).
    if (kette.status !== Z.WARTET_ANTWORT) {
      return { status: 409, daten: { ok: false, code: kette.status === Z.PAUSIERT ? "kette-pausiert" : "kette-nicht-offen" }, kette };
    }
    const ich = aktivePerson(m, sitzung.person, heute);
    if (!ich) return { status: 404, daten: { ok: false, code: "angebot-unbekannt" } };
    const a = (Array.isArray(m.anfragen) ? m.anfragen : []).find((x) =>
      istSystemAngebot(x) && x.id === anfrageId && x.ketteId === ketteId
      && gleich(x.personId, ich.id) && x.status === "offen");
    if (!a) return { status: 404, daten: { ok: false, code: "angebot-unbekannt" } };
    if (monatAbgeschlossen(m, a.von.slice(0, 7))) return { status: 409, daten: { ok: false, code: "monat-abgeschlossen" } };
    if (a.von < heute) return { status: 409, daten: { ok: false, code: "vergangen" } };

    // Lücke zwischenzeitlich geschlossen (Test K / Test L / C-13: bereits genehmigtes Angebot rekonstruiert BESETZT).
    if (!lueckeOffen(m, a.von, a.dienstId)) {
      const zu = await schliesseWennLueckeZu({ store, raum, mandantId: m.id, kette, mit, m, jetzt, ereignisse, protokollZeilen });
      if (!zu) return { status: 409, daten: { ok: false, code: "konflikt" } };
      return { status: 409, daten: { ok: false, code: "luecke-geschlossen" }, kette: zu };
    }

    const da = (Array.isArray(m.dienstarten) ? m.dienstarten : []).find((x) => gleich(x.id, a.dienstId));
    let kettePruef = zustandWechseln(kette, Z.ZUSAGE_NACHPRUEFUNG, { jetzt, grund: "zusage_eingegangen" });

    // Live-Nachprüfung (Test H + RB-5 + Eigendienst): offene Krankmeldung, eigener Dienst am selben Tag
    // oder neue Überschneidung/Ruhezeit zwischen Anfrage und Zusage blockieren atomar.
    const eigenerDienst = (() => {
      try { return personTag(m, ich, a.von).dienstId || null; } catch { return "nichtPruefbar"; }
    })();
    const dominoRegel = offenePersonenAm(m, a.von).map(String).includes(String(ich.id))
      ? "abwesenheit_offen"
      : (eigenerDienst ? "bereits_eingeteilt" : folgeHinderung(m, ich, a.von, da));
    if (dominoRegel) {
      const neuM = {
        ...m,
        anfragen: m.anfragen.map((x) => (x.id === a.id ? { ...x, status: "abgelehnt", antwort: `Regelprüfung: ${dominoRegel}` } : x)),
      };
      const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
      const ergSchreib = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
      if (!ergSchreib.ok) return { status: 409, daten: { ok: false, code: "konflikt" } };
      const offenIds = offeneAnfrageIdsDerKette(neuM, ketteId);
      const verbleibend = (kettePruef.offeneAnfragen || []).filter((oa) => oa.anfrageId !== a.id && offenIds.has(oa.anfrageId));
      if (verbleibend.length > 0) {
        const zurueck = zustandWechseln(kettePruef, Z.WARTET_ANTWORT, {
          jetzt,
          grund: `nachpruefung_${dominoRegel}_wartet_rest`,
          extra: { offeneAnfragen: verbleibend },
        });
        await schreibJSON(store, ketteSchluessel(raum, m.id, ketteId), zurueck);
        if (zurueck.fristBis) await warteSetzen(store, zurueck, zurueck.fristBis, "frist");
        return { status: 409, daten: { ok: false, code: "befund-sperrt", regel: dominoRegel }, kette: zurueck };
      }
      const weiter = zustandWechseln(zustandWechseln(kettePruef, Z.WEITERLEITUNG, { jetzt, grund: `nachpruefung_${dominoRegel}`, extra: { offeneAnfragen: [] } }),
        Z.ANFRAGE_AUSSTEHEND, { jetzt, grund: "naechste_runde" });
      const mitNeu = await bestandLesenStreng(store, raum);
      const mNeu = (mitNeu.bestand.mandanten || []).find((x) => gleich(x.id, m.id));
      const r = await rundeAusfuehren({ store, raum, mandantId: m.id, kette: weiter, mit: mitNeu, m: mNeu, konfig: ausfallketteKonfig(mNeu), jetzt, opt, ereignisse, protokollZeilen });
      return { status: 409, daten: { ok: false, code: "befund-sperrt", regel: dominoRegel }, kette: r.kette };
    }

    const kZelle = `${ich.id}|${a.von}`;
    const altAbw = istObj(m.abweichungen) ? m.abweichungen : {};
    const abweichungenNach = { ...altAbw, [kZelle]: a.dienstId };
    const besNachPruef = besetzung({ ...m, abweichungen: abweichungenNach }, a.von)[a.dienstId];
    const schliesstLuecke = !besNachPruef || besNachPruef.bedarfOffen === true
      || !Number.isFinite(besNachPruef.soll) || besNachPruef.diff >= 0;
    const anfragenNach = m.anfragen.map((x) => {
      if (x.id === a.id) return { ...x, status: "genehmigt" };
      if (schliesstLuecke && istSystemAngebot(x) && x.ketteId === ketteId && x.status === "offen") {
        return { ...x, status: "abgelehnt", antwort: "anderweitig besetzt" };
      }
      return x;
    });
    const einspruenge = [{
      id: `s${randomBytes(6).toString("hex")}`,
      personId: ich.id,
      datum: a.von,
      dienstId: a.dienstId,
      zeit: jetzt.toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
    }, ...(Array.isArray(m.einspruenge) ? m.einspruenge : [])];
    const kandidat = { ...m, anfragen: anfragenNach, einspruenge, abweichungen: abweichungenNach };

    const f = await fachlich(m, kandidat, {}, sitzung, heute, { pruefmodus: false, imBereich: (pid) => gleich(pid, ich.id) });
    if (f.absage && f.absage.daten.code === "bestaetigung-noetig") {
      // Beschäftigte bestätigen keine Warnungen selbst (§ 6.5 & § 6.9) -> KONFLIKT_MANUELL.
      // C-02: Offene Parallel-/Geschwisterangebote sauber schließen, damit keine spätere Zusage auf KONFLIKT_MANUELL crasht.
      const neuM = angeboteDerKetteSchliessen(m, ketteId, "Planung prüft Anfrage");
      if (neuM !== m) {
        const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
        const ergSchreib = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
        if (!ergSchreib.ok) return { status: 409, daten: { ok: false, code: "konflikt" } };
      }
      const konflikt = zustandWechseln(kettePruef, Z.KONFLIKT_MANUELL, {
        jetzt,
        grund: "warnung_planung_entscheidet",
        extra: { offeneAnfragen: [] },
      });
      await schreibJSON(store, ketteSchluessel(raum, m.id, ketteId), konflikt);
      await loeschSchluessel(store, warteSchluessel(raum, m.id, ketteId));
      ereignisse.push({ kette: konflikt, alt: null });
      protokollZeilen.push(protokollKurz("uebergang", konflikt, "warnung_planung_entscheidet"));
      return { status: 409, daten: { ok: false, code: "planung-entscheidet" }, kette: konflikt };
    }
    if (f.absage) {
      const neuM = {
        ...m,
        anfragen: m.anfragen.map((x) => (x.id === a.id ? { ...x, status: "abgelehnt", antwort: `Regelprüfung: ${f.absage.daten.code}` } : x)),
      };
      const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
      const ergSchreib = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
      if (!ergSchreib.ok) return { status: 409, daten: { ok: false, code: "konflikt" } };
      // C-02: In notfall_parallel erst weiterleiten, wenn keine Geschwisterangebote mehr offen sind.
      const offenIds = offeneAnfrageIdsDerKette(neuM, ketteId);
      const verbleibend = (kettePruef.offeneAnfragen || []).filter((oa) => oa.anfrageId !== a.id && offenIds.has(oa.anfrageId));
      if (verbleibend.length > 0) {
        const zurueck = zustandWechseln(kettePruef, Z.WARTET_ANTWORT, {
          jetzt,
          grund: `fachlich_${f.absage.daten.code}_wartet_rest`,
          extra: { offeneAnfragen: verbleibend },
        });
        await schreibJSON(store, ketteSchluessel(raum, m.id, ketteId), zurueck);
        if (zurueck.fristBis) await warteSetzen(store, zurueck, zurueck.fristBis, "frist");
        return { ...f.absage, kette: zurueck };
      }
      const weiter = zustandWechseln(zustandWechseln(kettePruef, Z.WEITERLEITUNG, { jetzt, grund: `fachlich_${f.absage.daten.code}`, extra: { offeneAnfragen: [] } }),
        Z.ANFRAGE_AUSSTEHEND, { jetzt, grund: "naechste_runde" });
      const mitNeu = await bestandLesenStreng(store, raum);
      const mNeu = (mitNeu.bestand.mandanten || []).find((x) => gleich(x.id, m.id));
      const r = await rundeAusfuehren({ store, raum, mandantId: m.id, kette: weiter, mit: mitNeu, m: mNeu, konfig: ausfallketteKonfig(mNeu), jetzt, opt, ereignisse, protokollZeilen });
      return { ...f.absage, kette: r.kette };
    }

    const mt = planungMitteilenKette(f.mandant, a, ich, kettePruef, heute);
    const neuBestand = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? mt.mandant : x)) };
    if (!pruefeGestalt(neuBestand, { vorher: mit.bestand }).ok) {
      return { status: 422, daten: { ok: false, code: "bestand-grenze" } };
    }
    const erg = await bestandSchreiben(store, raum, neuBestand, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
    if (!erg.ok) return { status: 409, daten: { ok: false, code: "konflikt" } };

    const nachLueckeZu = !lueckeOffen(mt.mandant, a.von, a.dienstId);
    if (nachLueckeZu) {
      const bisherZu = Array.isArray(kettePruef.besetztDurchListe)
        ? kettePruef.besetztDurchListe
        : (kettePruef.besetztDurch ? [kettePruef.besetztDurch] : []);
      const besetztExtra = bisherZu.length > 0
        ? { besetztDurch: String(ich.id), besetztDurchListe: [...new Set([...bisherZu, String(ich.id)])], offeneAnfragen: [], fehlt: 0 }
        : { besetztDurch: String(ich.id), offeneAnfragen: [], fehlt: 0 };
      const besetzt = zustandWechseln(kettePruef, Z.BESETZT, {
        jetzt,
        grund: "zugesagt",
        extra: besetztExtra,
      });
      await schreibJSON(store, ketteSchluessel(raum, m.id, ketteId), besetzt);
      await loeschSchluessel(store, warteSchluessel(raum, m.id, ketteId));
      await bereinigeKettenClaims(store, raum, m.id, ketteId, besetzt.version, true);
      protokollZeilen.push(protokollKurz("uebergang", besetzt, "zugesagt"));
      return {
        status: 200,
        daten: { ok: true, geschrieben: true, ketteId, status: Z.BESETZT, mitteilungen: mt.ids.length },
        zustellen: mt.ids,
        kette: besetzt,
      };
    }

    const besNachReal = besetzung(mt.mandant, a.von)[a.dienstId];
    const restFehlt = besNachReal && Number.isFinite(besNachReal.diff) ? Math.abs(besNachReal.diff) : Math.max(1, (kettePruef.fehlt || 2) - 1);
    const bisherListe = Array.isArray(kettePruef.besetztDurchListe)
      ? kettePruef.besetztDurchListe
      : (kettePruef.besetztDurch ? [kettePruef.besetztDurch] : []);
    const besetztDurchListe = [...new Set([...bisherListe, String(ich.id)])];
    const offenIds = offeneAnfrageIdsDerKette(mt.mandant, ketteId);
    const verbleibend = (kettePruef.offeneAnfragen || []).filter((oa) => oa.anfrageId !== a.id && offenIds.has(oa.anfrageId));
    if (verbleibend.length > 0) {
      const teil = zustandWechseln(kettePruef, Z.WARTET_ANTWORT, {
        jetzt,
        grund: "teilbesetzt_wartet_rest",
        extra: { fehlt: restFehlt, besetztDurch: String(ich.id), besetztDurchListe, offeneAnfragen: verbleibend },
      });
      await schreibJSON(store, ketteSchluessel(raum, m.id, ketteId), teil);
      if (teil.fristBis) await warteSetzen(store, teil, teil.fristBis, "frist");
      protokollZeilen.push(protokollKurz("uebergang", teil, "teilbesetzt_wartet_rest"));
      return {
        status: 200,
        daten: { ok: true, geschrieben: true, ketteId, status: Z.WARTET_ANTWORT, fehlt: restFehlt, mitteilungen: mt.ids.length },
        zustellen: mt.ids,
        kette: teil,
      };
    }
    const weiter = zustandWechseln(
      zustandWechseln(
        { ...kettePruef, fehlt: restFehlt, besetztDurch: String(ich.id), besetztDurchListe, offeneAnfragen: [] },
        Z.WEITERLEITUNG,
        { jetzt, grund: "teilbesetzt_naechste_runde" },
      ),
      Z.ANFRAGE_AUSSTEHEND,
      { jetzt, grund: "naechste_runde" },
    );
    const mitNeu = await bestandLesenStreng(store, raum);
    const mNeu = (mitNeu.bestand.mandanten || []).find((x) => gleich(x.id, m.id));
    const r = await rundeAusfuehren({
      store, raum, mandantId: m.id, kette: weiter, mit: mitNeu, m: mNeu, konfig: ausfallketteKonfig(mNeu), jetzt, opt, ereignisse, protokollZeilen,
    });
    protokollZeilen.push(protokollKurz("uebergang", r.kette, "teilbesetzt_naechste_runde"));
    return {
      status: 200,
      daten: { ok: true, geschrieben: true, ketteId, status: r.kette.status, fehlt: restFehlt, mitteilungen: mt.ids.length },
      zustellen: mt.ids,
      kette: r.kette,
    };
  });
  await nachEreignisseMelden(opt, ereignisse, protokollZeilen);
  return ergebnis;
}

/**
 * Ablehnung eines System-Angebots: speichert Ablehnung UND schreibt persistenten Sofort-Weiterleitungsauftrag
 * (`ausfallwarte:*`), sodass auch ein Crash unmittelbar danach keine Kette hängen lässt (Test J!).
 * @param {{ store: any, sitzung: any, ketteId: string, anfrageId: string, jetzt?: Date, opt?: Record<string, any> }} args
 */
export async function angebotAbsagenInKette({ store, sitzung, ketteId, anfrageId, jetzt = new Date(), opt = {} }) {
  if (!sitzungKannAntworten(sitzung)) return { status: 403, daten: { ok: false, code: "keine-berechtigung" } };
  const masterAn = opt.an === undefined ? AUSFALLKETTE_AN : opt.an;
  const raum = String(sitzung.bestand);
  const heute = betriebstag(jetzt);
  const ergebnis = await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, raum);
    const m = eigenerBetrieb(mit, sitzung);
    if (!m || !istAusfallketteAktiv(m, masterAn)) return { status: 404, daten: { ok: false, code: "angebot-unbekannt" } };
    const ich = aktivePerson(m, sitzung.person, heute);
    if (!ich) return { status: 404, daten: { ok: false, code: "angebot-unbekannt" } };
    const a = (Array.isArray(m.anfragen) ? m.anfragen : []).find((x) =>
      istSystemAngebot(x) && x.id === anfrageId && x.ketteId === ketteId
      && gleich(x.personId, ich.id) && x.status === "offen");
    if (!a) return { status: 404, daten: { ok: false, code: "angebot-unbekannt" } };

    const neuM = {
      ...m,
      anfragen: m.anfragen.map((x) => (x.id === a.id
        ? { ...x, status: "abgelehnt", antwort: "Von der angefragten Person abgesagt", abgesagtAm: jetzt.toISOString() }
        : x)),
    };
    const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
    if (!pruefeGestalt(neu, { vorher: mit.bestand }).ok) return { status: 422, daten: { ok: false, code: "bestand-grenze" } };
    const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: "Einsatz abgesagt" });
    if (!erg.ok) return { status: 409, daten: { ok: false, code: "konflikt" } };

    const kette = await liesJSON(store, ketteSchluessel(raum, m.id, ketteId));
    let zustellungLaeuft = false;
    let weiterleiten = false;
    let erwarteteVersion = null;
    if (kette && !ENDZUSTAENDE.has(kette.status) && kette.status !== Z.PAUSIERT) {
      erwarteteVersion = Number.isInteger(kette.version) ? kette.version : null;
      const altWarte = await liesJSON(store, warteSchluessel(raum, m.id, ketteId));
      const altFaelligMs = altWarte && altWarte.faelligAt ? Date.parse(altWarte.faelligAt) : NaN;
      zustellungLaeuft = istObj(altWarte) && altWarte.grund === "zustellung"
        && altWarte.erwarteteVersion === kette.version
        && Number.isFinite(altFaelligMs) && altFaelligMs <= jetzt.getTime();
      if (!zustellungLaeuft) {
        await warteSetzen(store, kette, jetzt.toISOString(), "ablehnung", { anfrageId: a.id });
        weiterleiten = true;
      }
    }
    return { status: 200, daten: { ok: true, geschrieben: true }, mandantId: m.id, zustellungLaeuft, weiterleiten, erwarteteVersion };
  });
  if (ergebnis.status === 200 && opt.sofortWeiterleiten !== false && ergebnis.weiterleiten) {
    await ketteWeiterleiten({
      store, raum, mandantId: ergebnis.mandantId, ketteId, grund: "ablehnung", anfrageId,
      erwarteteVersion: ergebnis.erwarteteVersion, jetzt, opt,
    });
  }
  return ergebnis;
}

/** Rückkanal bei endgültigem Push-/Zustellfehler (Test F). */
export async function aufZustellfehlerReagieren({ store, raum, mandantId, ketteId, anfrageId, jetzt = new Date(), opt = {} }) {
  return ketteWeiterleiten({ store, raum, mandantId, ketteId, grund: "zustellung", anfrageId, jetzt, opt });
}

/** Nur aktive Planungs-/Leitungssitzungen dürfen Ausfallketten steuern (nie Demo/Sicherung/Intelligence/Platzhalter). */
const darfKetteSteuern = (s) => istObj(s) && s.demo !== true && s.nurSicherung !== true
  && s.intelligence !== true && s.platzhalter !== true
  && (darf(s.rolle, "plan.edit.all") || darf(s.rolle, "plan.edit.unit"));

/**
 * Autorisierte Steuer-API für Planung/Leitung (§ 6.8: pause, fortsetzen, uebernehmen, abbrechen, notfall_oeffnen).
 * @param {{ store: any, sitzung: any, ketteId: string, aktion: string, jetzt?: Date, opt?: Record<string, any> }} args
 */
export async function ketteSteuernAktion({ store, sitzung, ketteId, aktion, jetzt = new Date(), opt = {} }) {
  if (!darfKetteSteuern(sitzung)) return { status: 403, daten: { ok: false, code: "keine-berechtigung" } };
  const raum = String(sitzung.bestand);
  const ereignisse = [];
  const protokollZeilen = [];
  const ergebnis = await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, raum);
    const m = eigenerBetrieb(mit, sitzung);
    if (!m) return { status: 404, daten: { ok: false, code: "betrieb-unbekannt" } };
    const kette = await liesJSON(store, ketteSchluessel(raum, m.id, ketteId));
    if (!kette) return { status: 404, daten: { ok: false, code: "kette-unbekannt" } };
    // C-04: Unit-Scoping für plan.edit.unit (SV) — keine Ketten fremder Einheiten steuerbar.
    if (!darf(sitzung.rolle, "plan.edit.all")) {
      const ich = aktivePerson(m, sitzung.person, betriebstag(jetzt));
      const eigene = ich ? eigeneEinheit(m, ich) : null;
      const imBereich = schichtBereich(m, sitzung);
      if (!ketteImBereich(kette, { eigene, imBereich })) {
        return { status: 403, daten: { ok: false, code: "keine-berechtigung" } };
      }
    }
    const konfig = ausfallketteKonfig(m);
    if ((aktion === "fortsetzen" || aktion === "notfall_oeffnen") && (!konfig.an || opt.an === false)) {
      return { status: 409, daten: { ok: false, code: "ausfallkette-inaktiv" } };
    }
    let neuKette;
    try {
      neuKette = ketteSteuern(kette, aktion, { durch: String(sitzung.person || sitzung.rolle), jetzt, konfig });
    } catch (e) {
      return { status: 409, daten: { ok: false, code: "steueraktion-abgewiesen", fehler: e.message } };
    }

    if (aktion === "abbrechen" || aktion === "uebernehmen") {
      const neuM = angeboteDerKetteSchliessen(m, ketteId, aktion === "abbrechen" ? "Plan geändert" : "Manuell übernommen");
      if (neuM !== m) {
        const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
        const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: String(sitzung.person || sitzung.rolle) });
        if (!erg.ok) return { status: 409, daten: { ok: false, code: "konflikt" } };
      }
      await loeschSchluessel(store, warteSchluessel(raum, m.id, ketteId));
      if (aktion === "abbrechen") ereignisse.push({ kette: neuKette, alt: null });
    } else if (aktion === "pause") {
      await loeschSchluessel(store, warteSchluessel(raum, m.id, ketteId));
    } else if (aktion === "fortsetzen" && neuKette.status === Z.WARTET_ANTWORT) {
      const hatOffene = offeneAnfrageIdsDerKette(m, ketteId).size > 0;
      if (!hatOffene) {
        await warteSetzen(store, neuKette, jetzt.toISOString(), "frist");
      } else if (neuKette.fristBis) {
        await warteSetzen(store, neuKette, neuKette.fristBis, "frist");
      }
    } else if (aktion === "fortsetzen" && neuKette.status === Z.KANDIDATEN_GEPRUEFT) {
      const weiter = zustandWechseln(neuKette, Z.ANFRAGE_AUSSTEHEND, { jetzt, durch: String(sitzung.person || sitzung.rolle), grund: "fortsetzen" });
      const r = await rundeAusfuehren({ store, raum, mandantId: m.id, kette: weiter, mit, m, konfig, jetzt, opt, ereignisse, protokollZeilen });
      if (r.konflikt) return { status: 409, daten: { ok: false, code: "konflikt" } };
      protokollZeilen.push(protokollKurz("steuern", r.kette, aktion));
      return { status: 200, daten: { ok: true, status: r.kette.status }, ...r };
    } else if (aktion === "notfall_oeffnen" && neuKette.status === Z.ANFRAGE_AUSSTEHEND) {
      const r = await rundeAusfuehren({ store, raum, mandantId: m.id, kette: neuKette, mit, m, konfig, jetzt, opt, ereignisse, protokollZeilen });
      if (r.konflikt) return { status: 409, daten: { ok: false, code: "konflikt" } };
      protokollZeilen.push(protokollKurz("steuern", r.kette, aktion));
      return { status: 200, daten: { ok: true, status: r.kette.status }, ...r };
    } else if (aktion === "notfall_oeffnen" && neuKette.status === Z.WARTET_ANTWORT && neuKette.fristBis) {
      await warteSetzen(store, neuKette, neuKette.fristBis, "frist");
    }
    await schreibJSON(store, ketteSchluessel(raum, m.id, ketteId), neuKette);
    protokollZeilen.push(protokollKurz("steuern", neuKette, aktion));
    return { status: 200, daten: { ok: true, status: neuKette.status }, kette: neuKette };
  });
  await nachEreignisseMelden(opt, ereignisse, protokollZeilen);
  return ergebnis;
}

/**
 * Restart-fester persistenter Hintergrund-Worker (§ 6.8, analog versand.mjs nachfassen()).
 * Holt alle fälligen `ausfallwarte:*` ab, beansprucht jede Aktion atomar über `setJSONWennNeu`
 * (`ausfallclaim:*` via link/EEXIST) — auch nach Prozess-Absturz geht kein Übergang verloren
 * und kein Kandidat wird doppelt angefragt!
 */
export async function ausfallNachfassen(store, { jetzt = new Date(), bis = Date.now() + 30_000, maxLaeufe = 50, abbruch = /** @type {() => boolean} */ (() => false), opt = {} } = {}) {
  const stoppen = () => abbruch() || Date.now() >= bis;
  if (stoppen()) return { bearbeitet: 0, uebersprungen: 0, ausgesetzt: 0 };
  const keys = await listeKeys(store, "ausfallwarte:");
  const jetztMs = jetzt.getTime();
  let bearbeitet = 0;
  let uebersprungen = 0;
  let ausgesetzt = 0;
  const claimFreigebenWennEigen = async (raum, cKey, claimDaten) => {
    try {
      await unterRaumsperre(String(raum), async () => {
        const akt = await liesJSON(store, cKey);
        if (!istObj(akt)) return;
        if (akt.claimedAt === claimDaten.claimedAt && akt.token === claimDaten.token) {
          await loeschSchluessel(store, cKey);
        }
      });
    } catch { /* Ablage/Sperre nicht erreichbar: Claim läuft über AUSFALL_CLAIM_FRIST_MS ab */ }
  };

  const kettenCache = { store, byMandant: new Map(), gen: 0 };
  const laufOpt = { ...opt, _kettenCache: kettenCache };
  aktiveKettenCaches.add(kettenCache);
  try {
  for (const key of keys) {
    if (bearbeitet >= maxLaeufe || stoppen()) break;
    const eintrag = await liesJSON(store, key);
    if (!istObj(eintrag)) continue;
    if (eintrag.ausgesetzt === true) {
      ausgesetzt++;
      continue;
    }
    if (!eintrag.faelligAt) continue;
    const faelligMs = Date.parse(eintrag.faelligAt);
    if (!Number.isFinite(faelligMs) || faelligMs > jetztMs) continue;
    if (!(await vertragLaufendFuerHintergrund(store, eintrag.raum, eintrag.mandantId, betriebstag(jetzt)))) {
      uebersprungen++;
      continue;
    }

    // Atomarer Claim per setJSONWennNeu (wie versand.mjs): höchstens ein Worker führt diesen Versionsschritt aus.
    const cKey = claimSchluessel(eintrag.raum, eintrag.mandantId, eintrag.ketteId, eintrag.erwarteteVersion);
    const claimDaten = { claimedAt: jetzt.toISOString(), token: randomBytes(8).toString("hex"), grund: eintrag.grund };
    let claimed = false;
    if (typeof store.setJSONWennNeu === "function") {
      claimed = await store.setJSONWennNeu(cKey, claimDaten);
      if (!claimed) {
        // Atomare Stale-Claim-Übernahme unter Raumsperre: höchstens ein Worker übernimmt einen abgestürzten Claim.
        claimed = await unterRaumsperre(String(eintrag.raum), async () => {
          const altClaim = await liesJSON(store, cKey);
          const altMs = altClaim && altClaim.claimedAt ? Date.parse(altClaim.claimedAt) : NaN;
          if (!Number.isFinite(altMs) || jetztMs - altMs < AUSFALL_CLAIM_FRIST_MS) return false;
          await schreibJSON(store, cKey, claimDaten);
          return true;
        });
        if (!claimed) {
          uebersprungen++;
          continue;
        }
      }
    } else {
      // C-11: fail-closed — ohne atomares setJSONWennNeu keinen unsicheren Claim schreiben.
      uebersprungen++;
      continue;
    }
    if (!claimed) continue;

    let erg;
    try {
      erg = await ketteWeiterleiten({
        store,
        raum: eintrag.raum,
        mandantId: eintrag.mandantId,
        ketteId: eintrag.ketteId,
        grund: eintrag.grund || "frist",
        anfrageId: eintrag.anfrageId || null,
        anfrageIds: Array.isArray(eintrag.anfrageIds) ? eintrag.anfrageIds : null,
        erwarteteVersion: Number.isInteger(eintrag.erwarteteVersion) ? eintrag.erwarteteVersion : null,
        jetzt,
        opt: laufOpt,
      });
    } catch (e) {
      const fehlerCode = String((e && (e.code || e.name)) || "Fehler").slice(0, 64);
      console.error(`Ausfallkette-Takt: Schritt fehlgeschlagen (${fehlerCode})`);
      let wurdeAusgesetzt = false;
      try {
        await unterRaumsperre(String(eintrag.raum), async () => {
          const wAkt = await liesJSON(store, key);
          if (!istObj(wAkt) || wAkt.erwarteteVersion !== eintrag.erwarteteVersion) return;
          const versuche = (Number.isInteger(wAkt.versuche) && wAkt.versuche >= 0 ? wAkt.versuche : 0) + 1;
          if (versuche >= AUSFALL_WARTE_ENDGUELTIG_MAX_VERSUCHE) {
            await schreibJSON(store, key, {
              ...wAkt,
              versuche,
              faelligAt: null,
              ausgesetzt: true,
              letzterFehler: fehlerCode,
              aktualisiertAm: jetzt.toISOString(),
            });
            wurdeAusgesetzt = true;
            console.error(`ALARM Ausfallkette-Takt: Warteauftrag nach ${versuche} Versuchen ausgesetzt (${fehlerCode})`);
          } else {
            const backoffMs = versuche < AUSFALL_WARTE_MAX_VERSUCHE
              ? Math.min(AUSFALL_FEHLER_BACKOFF_MS * (2 ** (versuche - 1)), AUSFALL_FEHLER_BACKOFF_MAX_MS)
              : AUSFALL_LANGSAM_BACKOFF_MS[versuche - AUSFALL_WARTE_MAX_VERSUCHE];
            await schreibJSON(store, key, {
              ...wAkt,
              versuche,
              faelligAt: new Date(jetztMs + backoffMs).toISOString(),
              letzterFehler: fehlerCode,
              aktualisiertAm: jetzt.toISOString(),
            });
          }
        });
      } catch { /* Sperre/Ablage gerade nicht schreibbar: Claim unten freigeben */ }
      if (wurdeAusgesetzt) ausgesetzt++;
      await claimFreigebenWennEigen(eintrag.raum, cKey, claimDaten);
      uebersprungen++;
      continue;
    }
    if (erg && (erg.schalterAus || erg.konflikt)) {
      // C-11: Bei vorübergehend abgeschaltetem Schalter oder Schreibkonflikt Warteauftrag behalten und eigenen Claim freigeben.
      await claimFreigebenWennEigen(eintrag.raum, cKey, claimDaten);
      uebersprungen++;
      continue;
    }
    if (erg && erg.veraltet) {
      // Veralteten Warteauftrag unter Raumsperre selbstheilen (Crash zwischen Kette und Warte) oder bereinigen,
      // damit keine Endlosschleife alle AUSFALL_CLAIM_FRIST_MS entsteht.
      await unterRaumsperre(String(eintrag.raum), async () => {
        const wAkt = await liesJSON(store, key);
        const kAkt = await liesJSON(store, ketteSchluessel(eintrag.raum, eintrag.mandantId, eintrag.ketteId));
        if (istObj(wAkt) && wAkt.erwarteteVersion === eintrag.erwarteteVersion) {
          if (kAkt && kAkt.status === Z.WARTET_ANTWORT && Number.isInteger(kAkt.version) && kAkt.version > eintrag.erwarteteVersion && kAkt.fristBis) {
            await warteSetzen(store, kAkt, kAkt.fristBis, "frist");
          } else if (!kAkt || ENDZUSTAENDE.has(kAkt.status) || kAkt.status === Z.PAUSIERT
            || kAkt.status === Z.ESKALIERT || kAkt.status === Z.KONFLIKT_MANUELL) {
            await loeschSchluessel(store, key);
          }
        }
        if (!kAkt || (Number.isInteger(kAkt.version) && Number.isInteger(eintrag.erwarteteVersion) && eintrag.erwarteteVersion < kAkt.version)) {
          await loeschSchluessel(store, cKey);
        }
      });
      uebersprungen++;
      continue;
    }
    if (erg && erg.uebersprungen && !erg.veraltet) {
      await loeschSchluessel(store, key);
    }
    if (erg && erg.kette && Number.isInteger(erg.kette.version)) {
      await bereinigeKettenClaims(store, eintrag.raum, eintrag.mandantId, eintrag.ketteId, erg.kette.version, ENDZUSTAENDE.has(erg.kette.status));
    }
    bearbeitet++;
  }
  if (!stoppen()) {
    await bereinigeAusfallClaims(store, { jetzt }).catch(() => {});
  }
  return { bearbeitet, uebersprungen, ausgesetzt };
  } finally {
    aktiveKettenCaches.delete(kettenCache);
  }
}
