/* ==========================================================================
   SERVERSPEICHER-BRÜCKE FÜR KANONISCHE RECHNUNGEN (W42 / S2-06)

   Verbindet den unveränderlichen Bestands-Rechnungsausgang (`bestand.rechnungen`
   in `kern:<raum>` / `bestand:<raum>`) mit Track B (`abrechnung:buchhaltung:zustand`)
   und dem Zahlungsstatus-Buch (`zahlung:zustand`) für Betreiber und berechtigte
   Kundenrollen (`leitung`, `kunde`):

     1. `kanonischenAbrechnungZustandLaden`: Fail-closed Validierung von
        `ABRECHNUNG_ZUSTAND_KEY` + dublettenfreie Projektion vorhandener
        Bestandsrechnungen inkl. Storno-Gegenbelegen (ohne `demo-*`-Räume).
     2. `bestandRechnungenInTrackBSynchronisieren`: Idempotente Schreibbrücke
        unter `ABRECHNUNG_ZUSTAND_SPERRE` nach `PUT /api/daten` bzw.
        `POST /api/bestand-anlegen` (inkl. nachgelagerter Storno-Gegenbuchungen).
     3. `kanonischeZahlungsstatusListeLaden`: Einheitliche Lesesicht für
        `/api/zahlungsstatus`, `/api/zahlungsstatus/rechnung-html` und
        `mandantVerzugLesen` ohne zusätzliche `store.list()`-Aufrufe im
        Einzelraum-/Kundenpfad.
   ========================================================================== */

import { unterRaumsperre } from "../raumsperre.mjs";
import { zustandErstellen } from "./korrektur-mahnwesen.mjs";
import {
  ABRECHNUNG_ZUSTAND_KEY,
  ABRECHNUNG_ZUSTAND_SPERRE,
  abrechnungZustandValidieren,
} from "../bank/bank-abgleich.mjs";
import {
  bestandRechnungenZuTrackBEintraegen,
  kanonischeRechnungsNummer,
  kanonischeZahlungsstatusRechnungenZusammenfuehren,
  raeumeKompatibel,
} from "./rechnungen-kanonisch.mjs";

const istObjekt = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const normSchluessel = (s) => (typeof s === "string" ? s.trim().toLowerCase() : "");

function istDemoRaum(raum) {
  return typeof raum === "string" && raum.trim().toLowerCase().startsWith("demo-");
}

async function bestandKernOderAltLesen(store, raum) {
  if (!store || typeof store.get !== "function") return null;
  const sauber = typeof raum === "string" ? raum.trim() : "";
  if (!sauber || istDemoRaum(sauber)) return null;
  try {
    const kern = await store.get(`kern:${sauber}`, { type: "json" });
    if (istObjekt(kern)) return kern;
    const alt = await store.get(`bestand:${sauber}`, { type: "json" });
    if (istObjekt(alt)) return alt;
  } catch {
    return null;
  }
  return null;
}

/**
 * Lädt `{ raum, rechnungen, mandanten }`-Quellen aus der Bestandsablage.
 * - Bei `bestandDirekt` oder `nurRaum` erfolgen exakt 0 `store.list()`-Aufrufe.
 * - `demo-*`-Räume werden strikt ausgeklammert.
 * @param {any} store
 * @param {{ nurRaum?: string | null, bestandDirekt?: any }} [opt]
 * @returns {Promise<Array<{ raum: string, rechnungen: any[], mandanten: any[] }>>}
 */
export async function bestandQuellenAusStoreLaden(
  store,
  { nurRaum = null, bestandDirekt = null } = {},
) {
  if (istObjekt(bestandDirekt)) {
    const raum = typeof nurRaum === "string" ? nurRaum.trim() : "";
    if (istDemoRaum(raum)) return [];
    const rechnungen = Array.isArray(bestandDirekt.rechnungen) ? bestandDirekt.rechnungen.filter(istObjekt) : [];
    if (rechnungen.length === 0) return [];
    const mandanten = Array.isArray(bestandDirekt.mandanten) ? bestandDirekt.mandanten.filter(istObjekt) : [];
    return [{ raum, rechnungen, mandanten }];
  }

  if (typeof nurRaum === "string" && nurRaum.trim()) {
    const raum = nurRaum.trim();
    if (istDemoRaum(raum)) return [];
    const b = await bestandKernOderAltLesen(store, raum);
    if (!b || !Array.isArray(b.rechnungen) || b.rechnungen.length === 0) return [];
    return [{
      raum,
      rechnungen: b.rechnungen.filter(istObjekt),
      mandanten: Array.isArray(b.mandanten) ? b.mandanten.filter(istObjekt) : [],
    }];
  }

  if (!store || typeof store.list !== "function") return [];

  const raeume = new Set();
  for (const prefix of ["kern:", "bestand:"]) {
    try {
      const res = await store.list({ prefix });
      const blobs = res && Array.isArray(res.blobs) ? res.blobs : [];
      for (const b of blobs) {
        const key = String((b && b.key) || "");
        if (!key.startsWith(prefix)) continue;
        const name = key.slice(prefix.length).trim();
        if (name && !istDemoRaum(name)) raeume.add(name);
      }
    } catch {
      return [];
    }
  }

  const quellen = [];
  for (const raum of [...raeume].sort()) {
    const b = await bestandKernOderAltLesen(store, raum);
    if (!b || !Array.isArray(b.rechnungen) || b.rechnungen.length === 0) continue;
    quellen.push({
      raum,
      rechnungen: b.rechnungen.filter(istObjekt),
      mandanten: Array.isArray(b.mandanten) ? b.mandanten.filter(istObjekt) : [],
    });
  }
  return quellen;
}

/**
 * Führt einen bereits validierten Track-B-Buchhaltungszustand (`abrZustand`)
 * verlust- und dublettenfrei mit Bestandsquellen (`[{ raum, rechnungen, mandanten }]`)
 * zusammen. Nachgelagerte Storno-Gegenbuchungen aus `bestand.rechnungen` werden
 * auch für bereits früher synchronisierte Bestandsrechnungen ergänzt.
 * @param {any} abrZustand
 * @param {Array<{ raum?: string, rechnungen?: any[], mandanten?: any[] }>} [bestandQuellen]
 * @returns {any}
 */
export function trackBZustandMitBestandQuellenZusammenfuehren(abrZustand, bestandQuellen = []) {
  const basis = istObjekt(abrZustand) && Array.isArray(abrZustand.rechnungen)
    ? abrZustand
    : zustandErstellen({});
  const quellen = Array.isArray(bestandQuellen) ? bestandQuellen.filter(istObjekt) : [];
  if (quellen.length === 0) return basis;

  const vergebeneIds = new Set(basis.rechnungen.map((r) => String(r.id)));
  const vorhandenNachMandantNr = new Map();
  for (const r of basis.rechnungen) {
    const mid = String(r.mandantId || "").trim();
    const nr = normSchluessel(kanonischeRechnungsNummer(r));
    if (!mid || !nr) continue;
    const key = `${mid}\0${nr}`;
    if (!vorhandenNachMandantNr.has(key)) vorhandenNachMandantNr.set(key, []);
    vorhandenNachMandantNr.get(key).push(r);
  }

  const stornierteRechnungIds = new Set(
    (Array.isArray(basis.korrekturBelege) ? basis.korrekturBelege : [])
      .filter((kb) => istObjekt(kb) && kb.art === "storno" && kb.ursprungsRechnungId)
      .map((kb) => String(kb.ursprungsRechnungId)),
  );
  const bekannteKorrekturIds = new Set(
    (Array.isArray(basis.korrekturBelege) ? basis.korrekturBelege : [])
      .filter((kb) => istObjekt(kb) && kb.id)
      .map((kb) => String(kb.id)),
  );

  const neueRechnungen = [];
  const neueKorrekturBelege = [];

  for (const q of quellen) {
    const qRaum = typeof q.raum === "string" ? q.raum.trim() : "";
    if (istDemoRaum(qRaum)) continue;
    const proj = bestandRechnungenZuTrackBEintraegen(q.rechnungen, {
      raum: qRaum,
      mandanten: q.mandanten,
      vergebeneIds,
    });

    const stornoZuProjId = new Map();
    for (const kb of proj.korrekturBelege) {
      stornoZuProjId.set(String(kb.ursprungsRechnungId), kb);
    }

    for (const pr of proj.rechnungen) {
      const mid = String(pr.mandantId || "").trim();
      const nr = normSchluessel(kanonischeRechnungsNummer(pr));
      const key = `${mid}\0${nr}`;
      const kandidaten = vorhandenNachMandantNr.get(key) || [];
      const bestehend = kandidaten.find((alt) => raeumeKompatibel(alt.raum, pr.raum)) || null;
      const stornoKb = stornoZuProjId.get(String(pr.id)) || null;

      if (bestehend) {
        if (stornoKb && !stornierteRechnungIds.has(String(bestehend.id)) && !bekannteKorrekturIds.has(String(stornoKb.id))) {
          const angepasstKb = {
            ...stornoKb,
            ursprungsRechnungId: String(bestehend.id),
            ursprungsNummer: String(bestehend.rechnungsNummer || bestehend.id),
          };
          neueKorrekturBelege.push(angepasstKb);
          stornierteRechnungIds.add(String(bestehend.id));
          bekannteKorrekturIds.add(String(angepasstKb.id));
        }
        continue;
      }

      neueRechnungen.push(pr);
      if (!vorhandenNachMandantNr.has(key)) vorhandenNachMandantNr.set(key, []);
      vorhandenNachMandantNr.get(key).push(pr);

      if (stornoKb && !bekannteKorrekturIds.has(String(stornoKb.id))) {
        neueKorrekturBelege.push(stornoKb);
        stornierteRechnungIds.add(String(pr.id));
        bekannteKorrekturIds.add(String(stornoKb.id));
      }
    }
  }

  if (neueRechnungen.length === 0 && neueKorrekturBelege.length === 0) {
    return basis;
  }

  return zustandErstellen({
    ...basis,
    rechnungen: [...basis.rechnungen, ...neueRechnungen],
    korrekturBelege: [...basis.korrekturBelege, ...neueKorrekturBelege],
  });
}

/**
 * Lädt `ABRECHNUNG_ZUSTAND_KEY` fail-closed und führt vorhandene Bestandsrechnungen
 * dublettenfrei in die kanonische Buchhaltungs-Lesesicht zusammen.
 * @param {any} store
 * @param {{ nurRaum?: string | null }} [opt]
 * @returns {Promise<{ ok: true, vorhanden: boolean, zustand: any } | { ok: false, status: number, code: string, fehler: string }>}
 */
export async function kanonischenAbrechnungZustandLaden(store, { nurRaum = null } = {}) {
  let roh;
  try {
    roh = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
  } catch {
    return {
      ok: false,
      status: 503,
      code: "STORE_BESCHAEDIGT",
      fehler: "Buchhaltungszustand konnte nicht gelesen werden (fail-closed).",
    };
  }
  const valid = abrechnungZustandValidieren(roh);
  if (!valid.ok) {
    return {
      ok: false,
      status: 503,
      code: valid.code || "STORE_BESCHAEDIGT",
      fehler: valid.fehler || "Buchhaltungszustand ist beschädigt (fail-closed).",
    };
  }
  const quellen = await bestandQuellenAusStoreLaden(store, { nurRaum });
  if (!valid.vorhanden && quellen.length === 0) {
    return { ok: true, vorhanden: false, zustand: valid.zustand };
  }
  const zustand = trackBZustandMitBestandQuellenZusammenfuehren(valid.zustand, quellen);
  return {
    ok: true,
    vorhanden: valid.vorhanden || zustand.rechnungen.length > 0,
    zustand,
  };
}

/**
 * Synchronisiert neu gespeicherte Bestandsrechnungen (und Storno-Gegenbuchungen)
 * idempotent und unveränderlich nach `ABRECHNUNG_ZUSTAND_KEY`.
 * @param {any} store
 * @param {{ raum?: string, rechnungen?: any[], mandanten?: any[] }} [opt]
 * @returns {Promise<{ ok: true, uebersprungen?: boolean, angelegt: number, stornos: number } | { ok: false, status?: number, code: string, fehler: string }>}
 */
export async function bestandRechnungenInTrackBSynchronisieren(
  store,
  { raum = "", rechnungen = [], mandanten = [] } = {},
) {
  const raumSauber = typeof raum === "string" ? raum.trim() : "";
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, code: "SPEICHER_UNGUELTIG", fehler: "Speicher unterstützt kein Lesen/Schreiben." };
  }
  if (istDemoRaum(raumSauber)) {
    return { ok: true, uebersprungen: true, angelegt: 0, stornos: 0 };
  }
  const liste = Array.isArray(rechnungen) ? rechnungen.filter(istObjekt) : [];
  if (liste.length === 0) {
    return { ok: true, angelegt: 0, stornos: 0 };
  }

  return unterRaumsperre(ABRECHNUNG_ZUSTAND_SPERRE, async () => {
    let roh;
    try {
      roh = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
    } catch {
      return { ok: false, status: 503, code: "STORE_BESCHAEDIGT", fehler: "Buchhaltungszustand nicht lesbar." };
    }
    const valid = abrechnungZustandValidieren(roh);
    if (!valid.ok) {
      return { ok: false, status: 503, code: valid.code || "STORE_BESCHAEDIGT", fehler: valid.fehler };
    }
    const vorRechnungen = valid.zustand.rechnungen.length;
    const vorKorrekturen = valid.zustand.korrekturBelege.length;
    const neuZustand = trackBZustandMitBestandQuellenZusammenfuehren(valid.zustand, [{
      raum: raumSauber,
      rechnungen: liste,
      mandanten: Array.isArray(mandanten) ? mandanten : [],
    }]);
    const angelegt = neuZustand.rechnungen.length - vorRechnungen;
    const stornos = neuZustand.korrekturBelege.length - vorKorrekturen;
    if (angelegt > 0 || stornos > 0) {
      await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, neuZustand);
    }
    return { ok: true, angelegt, stornos };
  });
}

/**
 * Baut die vereinheitlichte Zahlungsstatus-Liste aus `zahlung:zustand`,
 * Track B (`ABRECHNUNG_ZUSTAND_KEY`) und optional/für Kundenrollen `bestand.rechnungen`.
 * @param {any} store
 * @param {{
 *   depotRechnungen?: any[],
 *   heute?: string,
 *   nurRaum?: string | null,
 *   bestandDirekt?: any,
 *   einschliesslichBestand?: boolean,
 * }} [opt]
 * @returns {Promise<{ ok: true, rechnungen: any[] } | { ok: false, status: number, code: string, fehler: string }>}
 */
export async function kanonischeZahlungsstatusListeLaden(
  store,
  {
    depotRechnungen = [],
    heute = "",
    nurRaum = null,
    bestandDirekt = null,
    einschliesslichBestand = false,
  } = {},
) {
  let rohAbr = null;
  try {
    rohAbr = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
  } catch {
    return {
      ok: false,
      status: 503,
      code: "STORE_BESCHAEDIGT",
      fehler: "Buchhaltungszustand konnte nicht gelesen werden (fail-closed).",
    };
  }
  const valid = abrechnungZustandValidieren(rohAbr);
  if (!valid.ok) {
    return {
      ok: false,
      status: 503,
      code: valid.code || "STORE_BESCHAEDIGT",
      fehler: valid.fehler || "Buchhaltungszustand ist beschädigt (fail-closed).",
    };
  }

  let abrZustandEff = valid.vorhanden ? valid.zustand : null;
  if (einschliesslichBestand) {
    const quellen = await bestandQuellenAusStoreLaden(store, { nurRaum, bestandDirekt });
    if (quellen.length > 0) {
      abrZustandEff = trackBZustandMitBestandQuellenZusammenfuehren(valid.zustand, quellen);
    }
  }

  const rechnungen = kanonischeZahlungsstatusRechnungenZusammenfuehren({
    zahlungRechnungen: depotRechnungen,
    abrZustand: abrZustandEff,
    heute,
    einschliesslichBestand,
  });

  return { ok: true, rechnungen };
}
