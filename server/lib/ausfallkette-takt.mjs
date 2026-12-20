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
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { besetzung } from "./engine/plan.mjs";
import { folgeHinderung } from "./engine/einsatz.mjs";
import { fachlich, eigenerBetrieb } from "./plan-veroeffentlichen.mjs";
import { systemAngebotsmarke, istSystemAngebot } from "./einsatzangebot.mjs";
import { darf } from "./rechte.mjs";
import { qaModusAktiv } from "./qa-raum.mjs";
import {
  AUSFALLKETTE_AN,
  AUSFALLKETTE_ZUSTAENDE as Z,
  ENDZUSTAENDE,
  SYSTEM_AKTEUR_VON,
  ausfallketteKonfig,
  istAusfallketteAktiv,
  systemAkteurFuer,
  zustandWechseln,
  bestimmeDringlichkeit,
  berechneFristBis,
  waehleRundenGroesse,
  berechneKandidatenRangliste,
  baueNeutraleAnfrageMitteilung,
  berechneEskalationsAlternativen,
  ketteAnlegen,
  ketteSteuern,
  lueckeSchluessel,
} from "./ausfallkette.mjs";

export const AUSFALL_CLAIM_FRIST_MS = 2 * 60 * 1000;

export const ketteSchluessel = (raum, mandantId, ketteId) => `ausfallkette:${raum}:${mandantId}:${ketteId}`;
export const kettePraefix = (raum, mandantId) => `ausfallkette:${raum}:${mandantId}:`;
export const warteSchluessel = (raum, mandantId, ketteId) => `ausfallwarte:${raum}:${mandantId}:${ketteId}`;
export const claimSchluessel = (raum, mandantId, ketteId, version) => `ausfallclaim:${raum}:${mandantId}:${ketteId}:${version}`;
export const rotationSchluessel = (raum, mandantId) => `ausfallmeta:${raum}:${mandantId}:letzte-anfrage`;

const istObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const gleich = (a, b) => String(a) === String(b);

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
  await store.setJSON(key, wert);
}
async function loeschSchluessel(store, key) {
  if (!store || typeof store.delete !== "function") return;
  try { await store.delete(key); } catch { /* bereits weg */ }
}
async function listeKeys(store, prefix) {
  if (!store || typeof store.list !== "function") return [];
  const res = await store.list({ prefix });
  if (Array.isArray(res)) return res.map((x) => (typeof x === "string" ? x : x.key)).filter(Boolean);
  if (res && Array.isArray(res.blobs)) return res.blobs.map((b) => b.key).filter(Boolean);
  return [];
}

/** Lädt alle Ketten eines Betriebs aus der Ablage. */
export async function ladeBetriebsketten(store, raum, mandantId) {
  const keys = await listeKeys(store, kettePraefix(raum, mandantId));
  const out = [];
  for (const k of keys) {
    const d = await liesJSON(store, k);
    if (istObj(d) && typeof d.id === "string") out.push(d);
  }
  return out;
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

/** Lässt alle offenen System-Angebote einer Kette im Bestand verfallen (rein). */
function angeboteDerKetteSchliessen(m, ketteId, antwortText) {
  if (!Array.isArray(m.anfragen)) return m;
  let geaendert = false;
  const anfragen = m.anfragen.map((a) => {
    if (istSystemAngebot(a) && a.ketteId === ketteId && a.status === "offen") {
      geaendert = true;
      return { ...a, status: "abgelehnt", antwort: antwortText };
    }
    return a;
  });
  return geaendert ? { ...m, anfragen } : m;
}

/** Sammelt alle Personen, die in *anderen* offenen Ketten desselben Tags bereits angefragt sind. */
async function geblockteAmTag(store, raum, mandantId, datum, ausserKetteId) {
  const ketten = await ladeBetriebsketten(store, raum, mandantId);
  const block = new Set();
  for (const k of ketten) {
    if (k.id === ausserKetteId || ENDZUSTAENDE.has(k.status) || k.datum !== datum) continue;
    for (const oa of (k.offeneAnfragen || [])) {
      if (oa && oa.personId) block.add(String(oa.personId));
    }
  }
  return block;
}

/** Setzt/entfernt den persistenten Warteauftrag atomar. */
async function warteSetzen(store, kette, faelligAtIso, grund) {
  await schreibJSON(store, warteSchluessel(kette.raum, kette.mandantId, kette.id), {
    raum: kette.raum,
    mandantId: kette.mandantId,
    ketteId: kette.id,
    faelligAt: faelligAtIso,
    erwarteteVersion: kette.version,
    grund,
  });
}

/**
 * Erzeugt die nächste Anfragerunde einer Kette (sequenziell oder explizit freigegebenes notfall_parallel),
 * schreibt system-markierte Angebote + neutrale Mitteilungen unter `unterRaumsperre` mit `erwarteterStand`.
 * @param {{ store: any, raum: string, mandantId: string, kette: any, mit: any, m: any, konfig: any, jetzt: Date, opt?: Record<string, any> }} args
 */
async function rundeAusfuehren({ store, raum, mandantId, kette, mit, m, konfig, jetzt, opt = {} }) {
  const heute = betriebstag(jetzt);
  if (!lueckeOffen(m, kette.datum, kette.dienstId)) {
    const neuM = angeboteDerKetteSchliessen(m, kette.id, "anderweitig besetzt");
    if (neuM !== m) {
      const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
      await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
    }
    const geschlossen = zustandWechseln(kette, Z.GELOEST_EXTERN, { jetzt, grund: "luecke_geschlossen", extra: { offeneAnfragen: [] } });
    await schreibJSON(store, ketteSchluessel(raum, mandantId, kette.id), geschlossen);
    await loeschSchluessel(store, warteSchluessel(raum, mandantId, kette.id));
    return { kette: geschlossen, pushNachrichten: [] };
  }

  const da = (Array.isArray(m.dienstarten) ? m.dienstarten : []).find((x) => gleich(x.id, kette.dienstId));
  const rundenGroesse = waehleRundenGroesse(kette, konfig);
  const kandidaten = (kette.rangliste || []).slice(kette.cursor, kette.cursor + rundenGroesse);

  if (kandidaten.length === 0) {
    const alt = berechneEskalationsAlternativen(m, kette.datum, kette.dienstId);
    const eskaliert = zustandWechseln(kette, Z.ESKALIERT, {
      jetzt,
      grund: "kandidaten_erschoepft",
      extra: { offeneAnfragen: [], eskalation: { zeit: jetzt.toISOString(), grund: "kandidaten_erschoepft", alternativen: alt } },
    });
    await schreibJSON(store, ketteSchluessel(raum, mandantId, kette.id), eskaliert);
    await loeschSchluessel(store, warteSchluessel(raum, mandantId, kette.id));
    if (typeof opt.beiEskalation === "function") await opt.beiEskalation(eskaliert, alt);
    return { kette: eskaliert, pushNachrichten: [] };
  }

  const fristBis = berechneFristBis(kette.datum, da, kette.dringlichkeit, konfig, jetzt);
  const am = jetzt.toISOString();
  const neueAnfragen = [];
  const neueNachrichten = [];
  const pushNachrichten = [];
  const offeneAnfragen = [];
  const rundenPersonen = [];

  const systemAkteur = systemAkteurFuer(raum, mandantId, konfig.freigabeRef);
  for (const k of kandidaten) {
    if (!aktivePerson(m, k.personId, heute)) continue;
    const anfrageId = `ak-${randomBytes(5).toString("hex")}`;
    const marke = systemAngebotsmarke({ ketteId: kette.id, freigabeRef: systemAkteur.freigabeRef, am, fristBis });
    neueAnfragen.push({
      id: anfrageId,
      personId: k.personId,
      typ: "einsatz",
      status: "offen",
      erstellt: am,
      antwort: "",
      von: kette.datum,
      bis: kette.datum,
      dienstId: kette.dienstId,
      text: "Einsatzanfrage",
      ...marke,
    });
    const { nachricht, push } = baueNeutraleAnfrageMitteilung({ kette, personId: k.personId, da, fristBis, anfrageId });
    neueNachrichten.push(nachricht);
    pushNachrichten.push({ personId: k.personId, anfrageId, ...push });
    offeneAnfragen.push({ anfrageId, personId: k.personId, fristBis });
    rundenPersonen.push(k.personId);
  }

  if (offeneAnfragen.length === 0) {
    const vorgerueckt = { ...kette, cursor: kette.cursor + kandidaten.length };
    const weiter = zustandWechseln(vorgerueckt, Z.WEITERLEITUNG, { jetzt, grund: "keine_aktive_person" });
    const naechste = zustandWechseln(weiter, Z.ANFRAGE_AUSSTEHEND, { jetzt, grund: "naechste_runde" });
    return rundeAusfuehren({ store, raum, mandantId, kette: naechste, mit, m, konfig, jetzt, opt });
  }

  const neuM = {
    ...m,
    anfragen: [...neueAnfragen, ...(Array.isArray(m.anfragen) ? m.anfragen : [])],
    nachrichten: [...neueNachrichten, ...(Array.isArray(m.nachrichten) ? m.nachrichten : [])],
  };
  const neuBestand = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
  if (!pruefeGestalt(neuBestand, { vorher: mit.bestand }).ok) {
    throw new Error("Bestandsgrenze beim Erstellen der Einsatzanfrage erreicht.");
  }
  const erg = await bestandSchreiben(store, raum, neuBestand, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
  if (!erg.ok) throw new Error("Konflikt beim Schreiben der Einsatzanfrage.");

  await merkeRotation(store, raum, mandantId, rundenPersonen, am);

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
  await schreibJSON(store, ketteSchluessel(raum, mandantId, kette.id), wartend);
  await warteSetzen(store, wartend, fristBis, "frist");

  if (typeof opt.sendePush === "function") {
    for (const p of pushNachrichten) {
      const z = await opt.sendePush(p).catch(() => ({ ok: false, endgueltig: true, fehler: "push_ausnahme" }));
      if (z && z.ok === false && z.endgueltig === true) {
        await warteSetzen(store, wartend, jetzt.toISOString(), "zustellung");
      }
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
  return await unterRaumsperre(String(raum), async () => {
    const mit = await bestandLesenStreng(store, String(raum));
    const m = (mit.bestand.mandanten || []).find((x) => gleich(x.id, mandantId));
    if (!m || !istAusfallketteAktiv(m, masterAn)) return null;
    const heute = betriebstag(jetzt);
    if (datum < heute || monatAbgeschlossen(m, datum.slice(0, 7))) return null;
    if (!lueckeOffen(m, datum, dienstId)) return null;

    const konfig = ausfallketteKonfig(m);
    const schluessel = lueckeSchluessel(datum, dienstId, einheitId);
    const bestehend = (await ladeBetriebsketten(store, raum, mandantId))
      .find((k) => k.schluessel === schluessel && !ENDZUSTAENDE.has(k.status));
    if (bestehend) {
      const bes = besetzung(m, datum)[dienstId];
      const aktualisiert = { ...bestehend, soll: bes.soll, fehlt: Math.abs(bes.diff), aktualisiertAm: jetzt.toISOString() };
      await schreibJSON(store, ketteSchluessel(raum, mandantId, aktualisiert.id), aktualisiert);
      return { kette: aktualisiert, neu: false };
    }

    const bes = besetzung(m, datum)[dienstId];
    const da = (Array.isArray(m.dienstarten) ? m.dienstarten : []).find((x) => gleich(x.id, dienstId));
    const dringlichkeit = bestimmeDringlichkeit(datum, da, jetzt);
    const ketteId = `ak-${randomBytes(5).toString("hex")}`;
    let kette = ketteAnlegen({
      id: ketteId, raum, mandantId, datum, dienstId, einheitId,
      soll: bes.soll, fehlt: Math.abs(bes.diff), ausloeser, dringlichkeit,
      freigabeRef: konfig.freigabeRef, jetzt, ausfallPersonId,
    });
    if (opt.notfallParallel === true && konfig.notfallParallel) {
      kette.modus = "notfall_parallel";
    }

    const geblockt = await geblockteAmTag(store, raum, mandantId, datum, ketteId);
    const rotation = await ladeRotation(store, raum, mandantId);
    const rangliste = berechneKandidatenRangliste(m, datum, dienstId, {
      heute, ausfallPersonId, geblocktePersonen: geblockt, letzteAnfrageJePerson: rotation,
    });
    kette = zustandWechseln(kette, Z.KANDIDATEN_GEPRUEFT, { jetzt, grund: "eignung_und_ranking", extra: { rangliste } });
    if (rangliste.length === 0) {
      const alt = berechneEskalationsAlternativen(m, datum, dienstId);
      const eskaliert = zustandWechseln(kette, Z.ESKALIERT, {
        jetzt, grund: "keine_direkten_kandidaten",
        extra: { eskalation: { zeit: jetzt.toISOString(), grund: "keine_direkten_kandidaten", alternativen: alt } },
      });
      await schreibJSON(store, ketteSchluessel(raum, mandantId, kette.id), eskaliert);
      if (typeof opt.beiEskalation === "function") await opt.beiEskalation(eskaliert, alt);
      return { kette: eskaliert, neu: true };
    }
    kette = zustandWechseln(kette, Z.ANFRAGE_AUSSTEHEND, { jetzt, grund: "erste_runde" });
    const erg = await rundeAusfuehren({ store, raum, mandantId, kette, mit, m, konfig, jetzt, opt });
    return { kette: erg.kette, pushNachrichten: erg.pushNachrichten, neu: true };
  });
}

/**
 * Leitet eine offene Kette nach Ablehnung, Fristablauf, Zustellfehler oder hartem Konflikt weiter.
 * Schließt offene Angebote der aktuellen Runde (falls alle abgelaufen/überholt) und prüft zuerst,
 * ob die Lücke inzwischen extern geschlossen bzw. die Abwesenheit zurückgenommen wurde (Test L).
 * @param {{ store: any, raum: string, mandantId: string, ketteId: string, grund: string, anfrageId?: string | null, erwarteteVersion?: number | null, jetzt?: Date, opt?: Record<string, any> }} args
 * @returns {Promise<{ kette: any, uebersprungen?: boolean, veraltet?: boolean, wartetAufRest?: boolean, pushNachrichten?: any[] }>}
 */
export async function ketteWeiterleiten({ store, raum, mandantId, ketteId, grund, anfrageId = null, erwarteteVersion = null, jetzt = new Date(), opt = {} }) {
  const masterAn = opt.an === undefined ? AUSFALLKETTE_AN : opt.an;
  return await unterRaumsperre(String(raum), async () => {
    const kette = await liesJSON(store, ketteSchluessel(raum, mandantId, ketteId));
    if (!kette || ENDZUSTAENDE.has(kette.status) || kette.status === Z.PAUSIERT) return { kette, uebersprungen: true };
    if (erwarteteVersion !== null && kette.version !== erwarteteVersion) {
      return { kette, uebersprungen: true, veraltet: true };
    }
    const mit = await bestandLesenStreng(store, String(raum));
    const m = (mit.bestand.mandanten || []).find((x) => gleich(x.id, mandantId));
    if (!m || !istAusfallketteAktiv(m, masterAn)) return { kette, uebersprungen: true };
    const konfig = ausfallketteKonfig(m);

    // Lücke geschlossen (z. B. Abwesenheit zurückgenommen, Test L) -> Kette sauber beenden.
    if (!lueckeOffen(m, kette.datum, kette.dienstId)) {
      const neuM = angeboteDerKetteSchliessen(m, kette.id, "anderweitig besetzt");
      if (neuM !== m) {
        const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
        await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
      }
      const zu = zustandWechseln(kette, Z.GELOEST_EXTERN, { jetzt, grund: "luecke_geschlossen", extra: { offeneAnfragen: [] } });
      await schreibJSON(store, ketteSchluessel(raum, mandantId, kette.id), zu);
      await loeschSchluessel(store, warteSchluessel(raum, mandantId, kette.id));
      return { kette: zu };
    }

    // Bei notfall_parallel nur weiterleiten, wenn KEINE Anfrage dieser Runde mehr offen ist.
    const antwortText = grund === "frist" ? "Frist abgelaufen" : grund === "zustellung" ? "Nicht zustellbar" : "Abgelehnt";
    const verbleibend = (kette.offeneAnfragen || []).filter((oa) => (anfrageId ? oa.anfrageId !== anfrageId : false));
    if (grund === "frist" || grund === "zustellung") {
      const neuM = angeboteDerKetteSchliessen(m, kette.id, antwortText);
      if (neuM !== m) {
        const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
        await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
      }
    }
    if (grund === "ablehnung" && verbleibend.length > 0) {
      const halb = { ...kette, offeneAnfragen: verbleibend, version: kette.version + 1, aktualisiertAm: jetzt.toISOString() };
      await schreibJSON(store, ketteSchluessel(raum, mandantId, kette.id), halb);
      return { kette: halb, wartetAufRest: true };
    }

    const mitFrischemStand = await bestandLesenStreng(store, String(raum));
    const mFrisch = (mitFrischemStand.bestand.mandanten || []).find((x) => gleich(x.id, mandantId));
    let weiter = zustandWechseln({ ...kette, offeneAnfragen: [] }, Z.WEITERLEITUNG, { jetzt, grund });
    weiter = zustandWechseln(weiter, Z.ANFRAGE_AUSSTEHEND, { jetzt, grund: "naechste_runde" });
    return await rundeAusfuehren({ store, raum, mandantId, kette: weiter, mit: mitFrischemStand, m: mFrisch, konfig, jetzt, opt });
  });
}

/**
 * Atomare Annahme eines System-Angebots innerhalb einer Ausfallkette (Tests F, H, K!).
 * Unter `unterRaumsperre` + `erwarteterStand`: Live-Nachprüfung (Regeln, Ruhezeit, Nicht-Domino, Lücke offen).
 * Bei `notfall_parallel`: First-Commit-Wins — genau eine Zusage besetzt, alle anderen verfallen atomar!
 * @param {{ store: any, sitzung: any, ketteId: string, anfrageId: string, jetzt?: Date, opt?: Record<string, any> }} args
 */
export async function angebotZusagenInKette({ store, sitzung, ketteId, anfrageId, jetzt = new Date(), opt = {} }) {
  const masterAn = opt.an === undefined ? AUSFALLKETTE_AN : opt.an;
  const raum = String(sitzung.bestand);
  const heute = betriebstag(jetzt);
  return await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, raum);
    const m = eigenerBetrieb(mit, sitzung);
    if (!m || !istAusfallketteAktiv(m, masterAn)) return { status: 404, daten: { ok: false, code: "angebot-unbekannt" } };
    const kette = await liesJSON(store, ketteSchluessel(raum, m.id, ketteId));
    if (!kette || ENDZUSTAENDE.has(kette.status)) return { status: 409, daten: { ok: false, code: "luecke-geschlossen" } };
    const ich = aktivePerson(m, sitzung.person, heute);
    if (!ich) return { status: 404, daten: { ok: false, code: "angebot-unbekannt" } };
    const a = (Array.isArray(m.anfragen) ? m.anfragen : []).find((x) =>
      istSystemAngebot(x) && x.id === anfrageId && x.ketteId === ketteId
      && gleich(x.personId, ich.id) && x.status === "offen");
    if (!a) return { status: 404, daten: { ok: false, code: "angebot-unbekannt" } };
    if (monatAbgeschlossen(m, a.von.slice(0, 7))) return { status: 409, daten: { ok: false, code: "monat-abgeschlossen" } };
    if (a.von < heute) return { status: 409, daten: { ok: false, code: "vergangen" } };

    // Lücke zwischenzeitlich geschlossen (Test K / Test L) -> Angebot verwerfen, Kette GELOEST_EXTERN.
    if (!lueckeOffen(m, a.von, a.dienstId)) {
      const neuM = angeboteDerKetteSchliessen(m, ketteId, "anderweitig besetzt");
      const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
      await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
      const zu = zustandWechseln(kette, Z.GELOEST_EXTERN, { jetzt, grund: "luecke_geschlossen", extra: { offeneAnfragen: [] } });
      await schreibJSON(store, ketteSchluessel(raum, m.id, ketteId), zu);
      await loeschSchluessel(store, warteSchluessel(raum, m.id, ketteId));
      return { status: 409, daten: { ok: false, code: "luecke-geschlossen" }, kette: zu };
    }

    const da = (Array.isArray(m.dienstarten) ? m.dienstarten : []).find((x) => gleich(x.id, a.dienstId));
    let kettePruef = zustandWechseln(kette, Z.ZUSAGE_NACHPRUEFUNG, { jetzt, grund: "zusage_eingegangen" });

    // Live-Nicht-Domino-Prüfung (Test H: neue Überschneidung/Ruhezeit zwischen Anfrage und Zusage!)
    const dominoRegel = folgeHinderung(m, ich, a.von, da);
    if (dominoRegel) {
      const neuM = {
        ...m,
        anfragen: m.anfragen.map((x) => (x.id === a.id ? { ...x, status: "abgelehnt", antwort: `Regelprüfung: ${dominoRegel}` } : x)),
      };
      const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
      await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
      const verbleibend = (kettePruef.offeneAnfragen || []).filter((oa) => oa.anfrageId !== a.id);
      if (verbleibend.length > 0) {
        const zurueck = { ...kettePruef, status: Z.WARTET_ANTWORT, offeneAnfragen: verbleibend, version: kettePruef.version + 1 };
        await schreibJSON(store, ketteSchluessel(raum, m.id, ketteId), zurueck);
        return { status: 409, daten: { ok: false, code: "befund-sperrt", regel: dominoRegel }, kette: zurueck };
      }
      const weiter = zustandWechseln(zustandWechseln(kettePruef, Z.WEITERLEITUNG, { jetzt, grund: `nachpruefung_${dominoRegel}`, extra: { offeneAnfragen: [] } }),
        Z.ANFRAGE_AUSSTEHEND, { jetzt, grund: "naechste_runde" });
      const mitNeu = await bestandLesenStreng(store, raum);
      const mNeu = (mitNeu.bestand.mandanten || []).find((x) => gleich(x.id, m.id));
      const r = await rundeAusfuehren({ store, raum, mandantId: m.id, kette: weiter, mit: mitNeu, m: mNeu, konfig: ausfallketteKonfig(mNeu), jetzt, opt });
      return { status: 409, daten: { ok: false, code: "befund-sperrt", regel: dominoRegel }, kette: r.kette };
    }

    const kZelle = `${ich.id}|${a.von}`;
    const altAbw = istObj(m.abweichungen) ? m.abweichungen : {};
    const anfragenNach = m.anfragen.map((x) => {
      if (x.id === a.id) return { ...x, status: "genehmigt" };
      if (istSystemAngebot(x) && x.ketteId === ketteId && x.status === "offen") {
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
    const kandidat = { ...m, anfragen: anfragenNach, einspruenge, abweichungen: { ...altAbw, [kZelle]: a.dienstId } };

    const f = await fachlich(m, kandidat, {}, sitzung, heute, { pruefmodus: false, imBereich: (pid) => gleich(pid, ich.id) });
    if (f.absage && f.absage.daten.code === "bestaetigung-noetig") {
      // Beschäftigte bestätigen keine Warnungen selbst (§ 6.5 & § 6.9) -> KONFLIKT_MANUELL.
      const konflikt = zustandWechseln(kettePruef, Z.KONFLIKT_MANUELL, { jetzt, grund: "warnung_planung_entscheidet" });
      await schreibJSON(store, ketteSchluessel(raum, m.id, ketteId), konflikt);
      await loeschSchluessel(store, warteSchluessel(raum, m.id, ketteId));
      return { status: 409, daten: { ok: false, code: "planung-entscheidet" }, kette: konflikt };
    }
    if (f.absage) {
      const neuM = {
        ...m,
        anfragen: m.anfragen.map((x) => (x.id === a.id ? { ...x, status: "abgelehnt", antwort: `Regelprüfung: ${f.absage.daten.code}` } : x)),
      };
      const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
      await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: SYSTEM_AKTEUR_VON });
      const weiter = zustandWechseln(zustandWechseln(kettePruef, Z.WEITERLEITUNG, { jetzt, grund: `fachlich_${f.absage.daten.code}`, extra: { offeneAnfragen: [] } }),
        Z.ANFRAGE_AUSSTEHEND, { jetzt, grund: "naechste_runde" });
      const mitNeu = await bestandLesenStreng(store, raum);
      const mNeu = (mitNeu.bestand.mandanten || []).find((x) => gleich(x.id, m.id));
      const r = await rundeAusfuehren({ store, raum, mandantId: m.id, kette: weiter, mit: mitNeu, m: mNeu, konfig: ausfallketteKonfig(mNeu), jetzt, opt });
      return { ...f.absage, kette: r.kette };
    }

    const neuBestand = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? f.mandant : x)) };
    if (!pruefeGestalt(neuBestand, { vorher: mit.bestand }).ok) {
      return { status: 422, daten: { ok: false, code: "bestand-grenze" } };
    }
    const erg = await bestandSchreiben(store, raum, neuBestand, { erwarteterStand: mit.stand, durch: "Einsatz zugesagt (Ausfallkette)" });
    if (!erg.ok) return { status: 409, daten: { ok: false, code: "konflikt" } };

    const besetzt = zustandWechseln(kettePruef, Z.BESETZT, {
      jetzt,
      grund: "zugesagt",
      extra: { besetztDurch: String(ich.id), offeneAnfragen: [] },
    });
    await schreibJSON(store, ketteSchluessel(raum, m.id, ketteId), besetzt);
    await loeschSchluessel(store, warteSchluessel(raum, m.id, ketteId));
    return { status: 200, daten: { ok: true, geschrieben: true, ketteId, status: Z.BESETZT }, kette: besetzt };
  });
}

/**
 * Ablehnung eines System-Angebots: speichert Ablehnung UND schreibt persistenten Sofort-Weiterleitungsauftrag
 * (`ausfallwarte:*`), sodass auch ein Crash unmittelbar danach keine Kette hängen lässt (Test J!).
 * @param {{ store: any, sitzung: any, ketteId: string, anfrageId: string, jetzt?: Date, opt?: Record<string, any> }} args
 */
export async function angebotAbsagenInKette({ store, sitzung, ketteId, anfrageId, jetzt = new Date(), opt = {} }) {
  const raum = String(sitzung.bestand);
  const heute = betriebstag(jetzt);
  const ergebnis = await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, raum);
    const m = eigenerBetrieb(mit, sitzung);
    if (!m) return { status: 404, daten: { ok: false, code: "angebot-unbekannt" } };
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
    if (kette && !ENDZUSTAENDE.has(kette.status)) {
      await warteSetzen(store, kette, jetzt.toISOString(), "ablehnung");
    }
    return { status: 200, daten: { ok: true, geschrieben: true }, mandantId: m.id };
  });
  if (ergebnis.status === 200 && opt.sofortWeiterleiten !== false) {
    await ketteWeiterleiten({ store, raum, mandantId: ergebnis.mandantId, ketteId, grund: "ablehnung", anfrageId, jetzt, opt });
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

/** Autorisierte Steuer-API für Planung/Leitung (§ 6.8: pause, fortsetzen, uebernehmen, abbrechen, notfall_oeffnen). */
export async function ketteSteuernAktion({ store, sitzung, ketteId, aktion, jetzt = new Date(), opt = {} }) {
  if (!darfKetteSteuern(sitzung)) return { status: 403, daten: { ok: false, code: "keine-berechtigung" } };
  const raum = String(sitzung.bestand);
  return await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, raum);
    const m = eigenerBetrieb(mit, sitzung);
    if (!m) return { status: 404, daten: { ok: false, code: "betrieb-unbekannt" } };
    const kette = await liesJSON(store, ketteSchluessel(raum, m.id, ketteId));
    if (!kette) return { status: 404, daten: { ok: false, code: "kette-unbekannt" } };
    const konfig = ausfallketteKonfig(m);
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
        await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: String(sitzung.person || sitzung.rolle) });
      }
      await loeschSchluessel(store, warteSchluessel(raum, m.id, ketteId));
    } else if (aktion === "pause") {
      await loeschSchluessel(store, warteSchluessel(raum, m.id, ketteId));
    } else if (aktion === "fortsetzen" && neuKette.status === Z.WARTET_ANTWORT && neuKette.fristBis) {
      await warteSetzen(store, neuKette, neuKette.fristBis, "frist");
    } else if (aktion === "notfall_oeffnen" && neuKette.status === Z.ANFRAGE_AUSSTEHEND) {
      return { status: 200, daten: { ok: true }, ...(await rundeAusfuehren({ store, raum, mandantId: m.id, kette: neuKette, mit, m, konfig, jetzt, opt })) };
    }
    await schreibJSON(store, ketteSchluessel(raum, m.id, ketteId), neuKette);
    return { status: 200, daten: { ok: true, status: neuKette.status }, kette: neuKette };
  });
}

/**
 * Restart-fester persistenter Hintergrund-Worker (§ 6.8, analog versand.mjs nachfassen()).
 * Holt alle fälligen `ausfallwarte:*` ab, beansprucht jede Aktion atomar über `setJSONWennNeu`
 * (`ausfallclaim:*` via link/EEXIST) — auch nach Prozess-Absturz geht kein Übergang verloren
 * und kein Kandidat wird doppelt angefragt!
 */
export async function ausfallNachfassen(store, { jetzt = new Date(), bis = Date.now() + 30_000, maxLaeufe = 50, opt = {} } = {}) {
  const keys = await listeKeys(store, "ausfallwarte:");
  const jetztMs = jetzt.getTime();
  let bearbeitet = 0;
  let uebersprungen = 0;

  for (const key of keys) {
    if (bearbeitet >= maxLaeufe || Date.now() >= bis) break;
    const eintrag = await liesJSON(store, key);
    if (!istObj(eintrag) || !eintrag.faelligAt) continue;
    const faelligMs = Date.parse(eintrag.faelligAt);
    if (!Number.isFinite(faelligMs) || faelligMs > jetztMs) continue;

    // Atomarer Claim per setJSONWennNeu (wie versand.mjs): höchstens ein Worker führt diesen Versionsschritt aus.
    const cKey = claimSchluessel(eintrag.raum, eintrag.mandantId, eintrag.ketteId, eintrag.erwarteteVersion);
    const claimDaten = { claimedAt: jetzt.toISOString(), grund: eintrag.grund };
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
      await schreibJSON(store, cKey, claimDaten);
      claimed = true;
    }
    if (!claimed) continue;

    const erg = await ketteWeiterleiten({
      store,
      raum: eintrag.raum,
      mandantId: eintrag.mandantId,
      ketteId: eintrag.ketteId,
      grund: eintrag.grund || "frist",
      anfrageId: eintrag.anfrageId || null,
      erwarteteVersion: Number.isInteger(eintrag.erwarteteVersion) ? eintrag.erwarteteVersion : null,
      jetzt,
      opt,
    });
    if (erg && erg.uebersprungen && !erg.veraltet) {
      await loeschSchluessel(store, key);
    }
    bearbeitet++;
  }
  return { bearbeitet, uebersprungen };
}
