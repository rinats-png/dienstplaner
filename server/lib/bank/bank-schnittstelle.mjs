/* ==========================================================================
   W07-BANK — BANKUNABHÄNGIGE SCHNITTSTELLE (EBICS 3.0 / FinTS / Sidecar)

   Modulare Adapter-Schnittstelle ohne eigene Kryptografie-Protokolle:
     - Akzeptiert austauschbare Treiber für etablierte EBICS-3.0-/FinTS-
       Bibliotheken, externe Sidecars oder die lokale Testgegenstelle.
     - Strikte Trennung: technische Übertragung (`auftragEinreichen`) vs.
       persönliche Freigabe (`freigabeStatus` / `freigabeBestaetigen` — keine
       automatische Freigabe).
     - Store-gestützte persistente Idempotenz & atomare In-Flight-Sperre
       (`store.setJSONWennNeu`, kompatibel zu `server/lib/ablage.mjs`), damit
       weder Neustarts noch parallele Instanzen Doppelaufträge auslösen.
     - Unklarstatus-/Verbindungsabbruch-Erholung (`uebertragungPruefen` vor
       `wiederholen` — niemals blindes erneutes Einreichen).
     - Strikte Trennung `test` vs. `produktiv`: solange
       `LIVE_ZAHLUNG_FREIGEGEBEN === false` oder `BUCHUNG_AKTIV === false`,
       verweigert `produktiv` sämtliche Operationen fail-closed.
   ========================================================================== */

import { createHash, randomBytes } from "node:crypto";
import {
  liveZahlungFreigegeben,
  buchungAktiv,
  ADAPTER_FEHLERCODES,
  auditDetailsBereinigen,
} from "../zahlungsadapter.mjs";
import { GRENKE_BANK_PROFIL, EBICS_AUFTRAGSARTEN } from "./grenke-profil.mjs";
import { normalisiereBankProtokoll } from "./bank-konfig.mjs";

export const BANK_STATUS = Object.freeze({
  ENTWURF: "entwurf",
  IN_UEBERTRAGUNG: "in_uebertragung",
  UEBERTRAGUNG_UNKLAR: "uebertragung_unklar",
  WARTET_AUF_FREIGABE: "wartet_auf_freigabe",
  FREIGEGEBEN: "freigegeben",
  ABGESCHLOSSEN: "abgeschlossen",
  ABGEWIESEN: "abgewiesen",
  FEHLGESCHLAGEN: "fehlgeschlagen",
  STORNIERT: "storniert",
});

export const BANK_UEBERGAENGE = Object.freeze({
  entwurf: Object.freeze(["in_uebertragung", "storniert"]),
  in_uebertragung: Object.freeze(["wartet_auf_freigabe", "uebertragung_unklar", "abgewiesen", "fehlgeschlagen"]),
  uebertragung_unklar: Object.freeze(["wartet_auf_freigabe", "freigegeben", "abgeschlossen", "abgewiesen", "in_uebertragung"]),
  wartet_auf_freigabe: Object.freeze(["freigegeben", "abgeschlossen", "abgewiesen", "storniert"]),
  freigegeben: Object.freeze(["abgeschlossen", "abgewiesen"]),
  abgeschlossen: Object.freeze([]),
  abgewiesen: Object.freeze([]),
  fehlgeschlagen: Object.freeze([]),
  storniert: Object.freeze([]),
});

export const BANK_MODI = Object.freeze(["test", "produktiv"]);
export const BANK_PROTOKOLLE = Object.freeze(["ebics_3_0", "fints_hbci", "sidecar_extern", "synthetisch_test"]);
export const BANK_UPLOAD_ARTEN = Object.freeze(["CDD", "CDB"]);
export const BANK_DOWNLOAD_ARTEN = Object.freeze(["C52", "C53", "C54", "CRZ", "HAC", "PTK"]);

export const BANK_TREIBER_PFLICHTMETHODEN = Object.freeze([
  "einreichen",
  "freigabeStatusLesen",
  "freigabeBestaetigen",
  "uebertragungStatusLesen",
  "umsaetzeHolen",
]);

export const BANK_FEHLERCODES = Object.freeze({
  ...ADAPTER_FEHLERCODES,
  BANK_MODUS_GESPERRT: "BANK_MODUS_GESPERRT",
  BANK_TREIBER_UNGUELTIG: "BANK_TREIBER_UNGUELTIG",
  BANK_PROFIL_UNGUELTIG: "BANK_PROFIL_UNGUELTIG",
  BANK_FREIGABE_ERFORDERLICH: "BANK_FREIGABE_ERFORDERLICH",
  BANK_FREIGABE_ABGELEHNT: "BANK_FREIGABE_ABGELEHNT",
  BANK_UEBERTRAGUNG_UNKLAR: "BANK_UEBERTRAGUNG_UNKLAR",
  BANK_AUFTRAG_NICHT_GEFUNDEN: "BANK_AUFTRAG_NICHT_GEFUNDEN",
  BANK_AUFTRAG_STATUS_UNGUELTIG: "BANK_AUFTRAG_STATUS_UNGUELTIG",
  BANK_DUPLIKAT: "BANK_DUPLIKAT",
  BANK_IDEMPOTENZ_IN_BEARBEITUNG: "BANK_IDEMPOTENZ_IN_BEARBEITUNG",
  BANK_SPEICHER_FEHLER: "BANK_SPEICHER_FEHLER",
});

const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F]/; // eslint-disable-line no-control-regex
const IDEMPOTENZ_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const SEPA_REF_RE = /^[A-Za-z0-9+?:().,' -]{1,35}$/;
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MASKIERTE_IBAN_RE = /[A-Z]{2}\*\*\.\.\.[A-Z0-9]{4}/;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const AUTOMATISCHE_AKTEURE = new Set(["auto", "system", "bot", "cron", "daemon", "service"]);
const BETRAG_MAX_CENT = 1_000_000_000;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const klon = (x) => structuredClone(x);

function fehler(code, text, extra = {}) {
  return {
    ok: false,
    code,
    fehler: text,
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
    buchungAktiv: buchungAktiv(),
    ...extra,
  };
}

function hatVerbotenenSchluessel(wert, gesehen = new WeakSet()) {
  if (!wert || typeof wert !== "object") return false;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) return wert.some((el) => hatVerbotenenSchluessel(el, gesehen));
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) return true;
    if (hatVerbotenenSchluessel(wert[k], gesehen)) return true;
  }
  return false;
}

function textSauber(wert, max = 120) {
  if (typeof wert !== "string" || STEUERZEICHEN_RE.test(wert)) return null;
  const s = wert.trim();
  return s && s.length <= max ? s : null;
}

function enthaeltIban(text) {
  if (typeof text !== "string" || text.length < 15) return false;
  const b = auditDetailsBereinigen(text);
  return typeof b === "string" && b !== text && MASKIERTE_IBAN_RE.test(b);
}

function datumGueltig(s) {
  if (typeof s !== "string") return false;
  const m = TAG_RE.exec(s);
  if (!m) return false;
  const j = Number(m[1]), mo = Number(m[2]), t = Number(m[3]);
  const d = new Date(Date.UTC(j, mo - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
}

function kanonischHash(wert) {
  const k = (x) => {
    if (Array.isArray(x)) return `[${x.map((e) => (e === undefined ? "null" : k(e))).join(",")}]`;
    if (x && typeof x === "object") {
      return `{${Object.keys(x).filter((s) => x[s] !== undefined).sort()
        .map((s) => `${JSON.stringify(s)}:${k(x[s])}`).join(",")}}`;
    }
    return JSON.stringify(x) ?? "undefined";
  };
  return createHash("sha256").update(k(wert), "utf8").digest("hex");
}

function erzeugeSpeicherHuelle(store) {
  if (!store) {
    const karten = new Map();
    return {
      istPersistent: false,
      atomarerLock: true,
      async get(key) {
        return karten.has(key) ? klon(karten.get(key)) : null;
      },
      async setJSON(key, val) {
        karten.set(key, klon(val));
      },
      async setJSONWennNeu(key, val) {
        if (karten.has(key)) return false;
        karten.set(key, klon(val));
        return true;
      },
      async delete(key) {
        karten.delete(key);
      },
    };
  }
  const hatAtomar = typeof store.setJSONWennNeu === "function";
  const lokaleLocks = new Set();
  return {
    istPersistent: true,
    atomarerLock: hatAtomar,
    async get(key) {
      const roh = await store.get(key, { type: "json" });
      return roh === undefined ? null : roh;
    },
    async setJSON(key, val) {
      await store.setJSON(key, val);
    },
    async setJSONWennNeu(key, val) {
      if (hatAtomar) return Boolean(await store.setJSONWennNeu(key, val));
      if (lokaleLocks.has(key)) return false;
      lokaleLocks.add(key);
      try {
        const vorh = await store.get(key, { type: "json" });
        if (vorh !== null && vorh !== undefined) return false;
        await store.setJSON(key, val);
        return true;
      } finally {
        lokaleLocks.delete(key);
      }
    },
    async delete(key) {
      if (typeof store.delete === "function") await store.delete(key);
      else await store.setJSON(key, null);
    },
  };
}

/**
 * Prüft einen steckbaren Banktreiber (EBICS 3.0, FinTS, Sidecar oder Testgegenstelle)
 * strikt fail-closed gegen den Pflichtvertrag.
 * @param {any} treiber
 */
export function bankTreiberVertragPruefen(treiber) {
  if (!istObjekt(treiber)) {
    return fehler(BANK_FEHLERCODES.BANK_TREIBER_UNGUELTIG, "Banktreiber muss ein Objekt sein.");
  }
  if (hatVerbotenenSchluessel(treiber)) {
    return fehler(BANK_FEHLERCODES.PROTOTYP_SCHLUESSEL, "Banktreiber enthält unzulässigen Schlüssel.");
  }
  const treiberId = textSauber(treiber.treiberId, 80);
  if (!treiberId) {
    return fehler(BANK_FEHLERCODES.BANK_TREIBER_UNGUELTIG, "Banktreiber benötigt eine gültige treiberId.");
  }
  const normProtokoll = normalisiereBankProtokoll(treiber.protokoll, "kanal")
    || (typeof treiber.protokoll === "string" && BANK_PROTOKOLLE.includes(treiber.protokoll) ? treiber.protokoll : null);
  if (!normProtokoll) {
    return fehler(BANK_FEHLERCODES.BANK_TREIBER_UNGUELTIG, "Unbekanntes Bankprotokoll.");
  }
  if (typeof treiber.istTestTreiber !== "boolean") {
    return fehler(BANK_FEHLERCODES.BANK_TREIBER_UNGUELTIG, "Banktreiber muss istTestTreiber als Boolean ausweisen.");
  }
  if (!treiber.istTestTreiber && (!liveZahlungFreigegeben() || !buchungAktiv())) {
    return fehler(
      BANK_FEHLERCODES.BANK_MODUS_GESPERRT,
      "Produktiv-Banktreiber ist gesperrt (LIVE_ZAHLUNG_FREIGEGEBEN = false).",
    );
  }
  for (const m of BANK_TREIBER_PFLICHTMETHODEN) {
    if (typeof treiber[m] !== "function") {
      return fehler(BANK_FEHLERCODES.BANK_TREIBER_UNGUELTIG, `Pflichtmethode fehlt im Banktreiber: ${m}.`);
    }
  }
  return {
    ok: true,
    treiberId,
    protokoll: normProtokoll,
    istTestTreiber: treiber.istTestTreiber,
  };
}

/**
 * Erzeugt die bankunabhängige Schnittstelle mit strikter Trennung von
 * Übertragung und persönlicher Freigabe, persistenter Idempotenz, atomarer
 * In-Flight-Sperre, unveränderlicher Historie und Modus-Isolation.
 * @param {{
 *   profil?: Record<string, any>,
 *   treiber?: Record<string, any> | null,
 *   modus?: "test" | "produktiv",
 *   store?: any,
 *   jetzt?: () => string,
 *   audit?: (e: Record<string, any>) => void,
 * }} [optionen]
 */
export function erzeugeBankSchnittstelle(optionen = {}) {
  const opt = istObjekt(optionen) ? optionen : {};
  const modus = opt.modus === undefined ? "test" : opt.modus;
  if (!BANK_MODI.includes(modus)) {
    throw new Error("BANK_MODUS_UNGUELTIG");
  }
  const profil = istObjekt(opt.profil) ? opt.profil : GRENKE_BANK_PROFIL;
  const treiber = opt.treiber ?? null;
  const treiberPruef = treiber ? bankTreiberVertragPruefen(treiber) : null;
  const speicher = erzeugeSpeicherHuelle(opt.store ?? null);
  const jetztFn = typeof opt.jetzt === "function" ? opt.jetzt : () => new Date().toISOString(); // zeit-ok: Fallback-Uhr falls kein fester Prüfzeitstempel injiziert
  const auditFn = typeof opt.audit === "function" ? opt.audit : null;

  const produktivGesperrt = () => modus === "produktiv" && (!liveZahlungFreigegeben() || !buchungAktiv());
  const modusKonflikt = Boolean(
    treiber
    && typeof treiber.istTestTreiber === "boolean"
    && ((modus === "test" && !treiber.istTestTreiber) || (modus === "produktiv" && treiber.istTestTreiber)),
  );
  const einsatzbereit = () => !produktivGesperrt()
    && !modusKonflikt
    && Boolean(treiberPruef && treiberPruef.ok);

  const auftragKey = (auftragId) => `bank:${modus}:auftrag:${auftragId}`;
  const idemKey = (mandantId, key) => `bank:${modus}:idem:${kanonischHash([modus, mandantId, key])}`;
  const lockKey = (mandantId, key) => `bank:${modus}:lock:${kanonischHash([modus, mandantId, key])}`;

  function protokolliere(aktion, daten) {
    if (!auditFn) return;
    try {
      auditFn(auditDetailsBereinigen({
        bereich: "bank_schnittstelle",
        modus,
        profilId: profil.profilId || "unbekannt",
        aktion,
        zeit: jetztFn(),
        ...daten,
      }));
    } catch {
      /* Audit-Fehler blockieren niemals Fail-Closed-Antworten oder Lock-Release */
    }
  }

  function betriebsCheck() {
    if (produktivGesperrt()) {
      return fehler(
        BANK_FEHLERCODES.BANK_MODUS_GESPERRT,
        "Produktiv-Bankmodus ist gesperrt (LIVE_ZAHLUNG_FREIGEGEBEN = false, BUCHUNG_AKTIV = false).",
      );
    }
    if (modusKonflikt) {
      return fehler(
        BANK_FEHLERCODES.BANK_MODUS_GESPERRT,
        "Test-/Produktiv-Trennung verletzt (Treiber passt nicht zum gewählten Modus).",
      );
    }
    if (!treiberPruef || !treiberPruef.ok) {
      return treiberPruef || fehler(BANK_FEHLERCODES.BANK_TREIBER_UNGUELTIG, "Kein gültiger Banktreiber konfiguriert.");
    }
    return null;
  }

  function historieAnhaengen(auftrag, zuStatus, ereignis, zeit, extra = {}) {
    const von = auftrag.status;
    auftrag.status = zuStatus;
    auftrag.geaendertAm = zeit;
    auftrag.verlauf.push({
      nr: auftrag.verlauf.length + 1,
      zeit,
      von,
      zu: zuStatus,
      ereignis,
      ...extra,
    });
  }

  async function auftragEinreichen(eingabe) {
    const sperre = betriebsCheck();
    if (sperre) {
      protokolliere("auftrag_abgelehnt", { code: sperre.code });
      return sperre;
    }
    if (!istObjekt(eingabe) || hatVerbotenenSchluessel(eingabe)) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe.");
    }
    const mandantId = textSauber(eingabe.mandantId, 120);
    if (!mandantId || enthaeltIban(mandantId)) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId fehlt oder ist ungültig.");
    }
    const idempotenzSchluessel = textSauber(eingabe.idempotenzSchluessel, 128);
    if (!idempotenzSchluessel || !IDEMPOTENZ_RE.test(idempotenzSchluessel) || enthaeltIban(idempotenzSchluessel)) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "idempotenzSchluessel fehlt oder ist ungültig (8..128 ASCII-Zeichen).");
    }
    const auftragsart = textSauber(eingabe.auftragsart, 16);
    if (!auftragsart || !BANK_UPLOAD_ARTEN.includes(auftragsart)) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "auftragsart muss CDD oder CDB sein.");
    }
    if (typeof eingabe.betragCent !== "number" || !Number.isSafeInteger(eingabe.betragCent) || eingabe.betragCent <= 0 || eingabe.betragCent > BETRAG_MAX_CENT) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "betragCent muss eine positive ganze Zahl (Cent) sein.");
    }
    const waehrung = eingabe.waehrung === undefined ? "EUR" : eingabe.waehrung;
    if (waehrung !== "EUR") {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "Nur EUR wird unterstützt.");
    }
    let endeZuEndeId = null;
    if (eingabe.endeZuEndeId !== undefined && eingabe.endeZuEndeId !== null) {
      const e2e = textSauber(eingabe.endeZuEndeId, 35);
      if (!e2e || !SEPA_REF_RE.test(e2e) || enthaeltIban(e2e)) {
        return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "endeZuEndeId ist ungültig.");
      }
      endeZuEndeId = e2e;
    }
    let anzahlTransaktionen = 1;
    if (eingabe.anzahlTransaktionen !== undefined && eingabe.anzahlTransaktionen !== null) {
      if (!Number.isSafeInteger(eingabe.anzahlTransaktionen) || eingabe.anzahlTransaktionen < 1 || eingabe.anzahlTransaktionen > 10_000) {
        return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "anzahlTransaktionen ist ungültig.");
      }
      anzahlTransaktionen = eingabe.anzahlTransaktionen;
    }
    if (profil.einzellimitCent !== null && profil.einzellimitCent !== undefined && eingabe.betragCent > profil.einzellimitCent) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "Betrag überschreitet das konfigurierte Einzellimit.");
    }
    if (profil.sammlerMaxTransaktionen !== null && profil.sammlerMaxTransaktionen !== undefined && anzahlTransaktionen > profil.sammlerMaxTransaktionen) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "Transaktionsanzahl überschreitet das konfigurierte Sammlerlimit.");
    }
    const ausfuehrungsDatum = eingabe.ausfuehrungsDatum === undefined || eingabe.ausfuehrungsDatum === null
      ? null
      : (datumGueltig(eingabe.ausfuehrungsDatum) ? eingabe.ausfuehrungsDatum : false);
    if (ausfuehrungsDatum === false) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "ausfuehrungsDatum muss JJJJ-MM-TT sein.");
    }
    const erfordertFreigabe = eingabe.erfordertFreigabe !== false;
    const veuGetrennt = (profil.veuModus || "getrennt_persoenlich") === "getrennt_persoenlich";
    if (veuGetrennt && eingabe.erfordertFreigabe === false) {
      return fehler(
        BANK_FEHLERCODES.BANK_FREIGABE_ERFORDERLICH,
        "Getrennte persönliche Freigabe (VEU) kann bei diesem Bankprofil nicht umgangen werden.",
      );
    }
    const payloadHash = typeof eingabe.payloadHash === "string" && /^[0-9a-f]{64}$/i.test(eingabe.payloadHash.trim())
      ? eingabe.payloadHash.trim().toLowerCase()
      : kanonischHash({ auftragsart, betragCent: eingabe.betragCent, waehrung, anzahlTransaktionen, endeZuEndeId, ausfuehrungsDatum });
    const signatur = kanonischHash({
      mandantId,
      auftragsart,
      betragCent: eingabe.betragCent,
      waehrung,
      anzahlTransaktionen,
      endeZuEndeId,
      ausfuehrungsDatum,
      erfordertFreigabe,
      payloadHash,
    });

    const iKey = idemKey(mandantId, idempotenzSchluessel);
    const lKey = lockKey(mandantId, idempotenzSchluessel);

    let bekannt;
    try {
      bekannt = await speicher.get(iKey);
    } catch {
      return fehler(BANK_FEHLERCODES.BANK_SPEICHER_FEHLER, "Idempotenzspeicher nicht erreichbar.");
    }
    if (bekannt && istObjekt(bekannt)) {
      if (bekannt.signatur !== signatur) {
        return fehler(BANK_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "idempotenzSchluessel wurde bereits mit abweichenden Auftragsdaten verwendet.");
      }
      const vorhAuftrag = await speicher.get(auftragKey(bekannt.auftragId));
      return {
        ok: true,
        idempotent: true,
        auftrag: vorhAuftrag ? klon(vorhAuftrag) : null,
      };
    }

    let lockErhalten = false;
    try {
      lockErhalten = await speicher.setJSONWennNeu(lKey, { signatur, zeit: jetztFn() });
    } catch {
      return fehler(BANK_FEHLERCODES.BANK_SPEICHER_FEHLER, "In-Flight-Sperre konnte nicht gesetzt werden.");
    }
    if (!lockErhalten) {
      let aktivLock = null;
      try {
        aktivLock = await speicher.get(lKey);
      } catch { /* fallback in_bearbeitung */ }
      if (aktivLock && aktivLock.signatur && aktivLock.signatur !== signatur) {
        return fehler(BANK_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "idempotenzSchluessel wird bereits mit abweichenden Auftragsdaten verarbeitet.");
      }
      return fehler(BANK_FEHLERCODES.BANK_IDEMPOTENZ_IN_BEARBEITUNG, "Auftrag wird bereits übertragen.", { wiederholbar: true });
    }

    const zeit = jetztFn();
    const auftragId = `ba_${randomBytes(6).toString("hex")}`;
    const auftrag = {
      auftragId,
      mandantId,
      modus,
      profilId: profil.profilId || "unbekannt",
      treiberId: treiberPruef.treiberId,
      protokoll: treiberPruef.protokoll,
      auftragsart,
      betragCent: eingabe.betragCent,
      waehrung,
      anzahlTransaktionen,
      endeZuEndeId,
      ausfuehrungsDatum,
      erfordertFreigabe,
      payloadHash,
      idempotenzHash: kanonischHash([modus, mandantId, idempotenzSchluessel]),
      bankReferenz: null,
      status: BANK_STATUS.ENTWURF,
      wiederholungErlaubt: false,
      letztePruefung: null,
      erstelltAm: zeit,
      geaendertAm: zeit,
      verlauf: [{ nr: 1, zeit, von: null, zu: BANK_STATUS.ENTWURF, ereignis: "auftrag_angelegt" }],
    };

    try {
      // Zweitprüfung nach Lock-Erwerb (gegen Race nach parallelem Abschluss).
      const nachLock = await speicher.get(iKey);
      if (nachLock && istObjekt(nachLock)) {
        if (nachLock.signatur !== signatur) {
          return fehler(BANK_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "idempotenzSchluessel wurde bereits mit abweichenden Auftragsdaten verwendet.");
        }
        const vorh = await speicher.get(auftragKey(nachLock.auftragId));
        return { ok: true, idempotent: true, auftrag: vorh ? klon(vorh) : null };
      }

      // Intent vor Übertragung persistent speichern (Crash-/Disconnect-Sicherheit).
      historieAnhaengen(auftrag, BANK_STATUS.IN_UEBERTRAGUNG, "uebertragung_gestartet", zeit);
      await speicher.setJSON(auftragKey(auftragId), auftrag);
      await speicher.setJSON(iKey, { signatur, auftragId, zeit });

      let antwort;
      try {
        antwort = await treiber.einreichen({
          auftragId,
          mandantId,
          modus,
          idempotenzHash: auftrag.idempotenzHash,
          auftragsart,
          betragCent: auftrag.betragCent,
          waehrung,
          anzahlTransaktionen,
          endeZuEndeId,
          ausfuehrungsDatum,
          payloadHash,
          erfordertFreigabe,
        });
      } catch {
        const zFehler = jetztFn();
        historieAnhaengen(auftrag, BANK_STATUS.UEBERTRAGUNG_UNKLAR, "verbindungsabbruch", zFehler);
        await speicher.setJSON(auftragKey(auftragId), auftrag);
        protokolliere("uebertragung_unklar", { auftragId, mandantId, auftragsart, grund: "exception" });
        return fehler(
          BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR,
          "Übertragungsstatus unklar (Verbindungsabbruch). Vor erneutem Versand uebertragungPruefen ausführen.",
          { auftragId, status: BANK_STATUS.UEBERTRAGUNG_UNKLAR, wiederholungNurNachPruefung: true, auftrag: klon(auftrag) },
        );
      }

      const zEnde = jetztFn();
      if (!istObjekt(antwort) || antwort.ok !== true) {
        if (antwort && antwort.eindeutigAbgelehnt === true) {
          const code = antwort.code === BANK_FEHLERCODES.BANK_DUPLIKAT ? BANK_FEHLERCODES.BANK_DUPLIKAT : "BANK_ABGEWIESEN";
          historieAnhaengen(auftrag, BANK_STATUS.ABGEWIESEN, "bank_abweisung", zEnde, { code });
          await speicher.setJSON(auftragKey(auftragId), auftrag);
          protokolliere("auftrag_abgewiesen", { auftragId, mandantId, code });
          return fehler(code, "Auftrag wurde von der Bank eindeutig abgewiesen.", { auftragId, status: BANK_STATUS.ABGEWIESEN, auftrag: klon(auftrag) });
        }
        historieAnhaengen(auftrag, BANK_STATUS.UEBERTRAGUNG_UNKLAR, "antwort_unklar", zEnde, {
          code: antwort && typeof antwort.code === "string" ? antwort.code : "UNKLAR",
        });
        await speicher.setJSON(auftragKey(auftragId), auftrag);
        protokolliere("uebertragung_unklar", { auftragId, mandantId, auftragsart });
        return fehler(
          BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR,
          "Übertragungsstatus unklar. Vor erneutem Versand uebertragungPruefen ausführen.",
          { auftragId, status: BANK_STATUS.UEBERTRAGUNG_UNKLAR, wiederholungNurNachPruefung: true, auftrag: klon(auftrag) },
        );
      }

      if (typeof antwort.bankReferenz === "string" && antwort.bankReferenz.trim() && !STEUERZEICHEN_RE.test(antwort.bankReferenz)) {
        auftrag.bankReferenz = antwort.bankReferenz.trim().slice(0, 80);
      }
      // Strikte Trennung: technische Übertragung erteilt niemals automatisch persönliche Freigabe.
      const zielStatus = veuGetrennt || erfordertFreigabe || antwort.status === BANK_STATUS.WARTET_AUF_FREIGABE
        ? BANK_STATUS.WARTET_AUF_FREIGABE
        : BANK_STATUS.FREIGEGEBEN;
      historieAnhaengen(auftrag, zielStatus, "uebertragung_bestaetigt", zEnde, {
        ...(auftrag.bankReferenz ? { bankReferenz: auftrag.bankReferenz } : {}),
      });
      await speicher.setJSON(auftragKey(auftragId), auftrag);
      protokolliere("auftrag_eingereicht", { auftragId, mandantId, auftragsart, status: zielStatus });
      return { ok: true, idempotent: false, auftrag: klon(auftrag) };
    } catch {
      return fehler(BANK_FEHLERCODES.BANK_SPEICHER_FEHLER, "Auftrag konnte nicht sicher gespeichert werden.");
    } finally {
      if (lockErhalten) {
        await speicher.delete(lKey).catch(() => {});
      }
    }
  }

  async function auftragLaden(mandantId, auftragId) {
    const mId = textSauber(mandantId, 120);
    const aId = textSauber(auftragId, 80);
    if (!mId || !aId || enthaeltIban(mId) || enthaeltIban(aId)) {
      return { ok: false, antwort: fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId und auftragId sind erforderlich.") };
    }
    let auftrag;
    try {
      auftrag = await speicher.get(auftragKey(aId));
    } catch {
      return { ok: false, antwort: fehler(BANK_FEHLERCODES.BANK_SPEICHER_FEHLER, "Auftragsspeicher nicht erreichbar.") };
    }
    if (!auftrag || !istObjekt(auftrag)) {
      return { ok: false, antwort: fehler(BANK_FEHLERCODES.BANK_AUFTRAG_NICHT_GEFUNDEN, "Bankauftrag nicht gefunden.") };
    }
    if (auftrag.mandantId !== mId) {
      return { ok: false, antwort: fehler(BANK_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Auftrag gehört zu einem anderen Mandanten.") };
    }
    return { ok: true, auftrag };
  }

  async function freigabeStatus(eingabe) {
    const sperre = betriebsCheck();
    if (sperre) return sperre;
    if (!istObjekt(eingabe)) return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe.");
    const laden = await auftragLaden(eingabe.mandantId, eingabe.auftragId);
    if (!laden.ok) return laden.antwort;
    const { auftrag } = laden;
    if (auftrag.status !== BANK_STATUS.WARTET_AUF_FREIGABE) {
      return {
        ok: true,
        status: auftrag.status,
        freigabeErforderlich: false,
        auftrag: klon(auftrag),
      };
    }
    try {
      const bankStatus = await treiber.freigabeStatusLesen({
        auftragId: auftrag.auftragId,
        mandantId: auftrag.mandantId,
        bankReferenz: auftrag.bankReferenz,
      });
      return {
        ok: true,
        status: auftrag.status,
        bankFreigabeStatus: bankStatus && typeof bankStatus.status === "string" ? bankStatus.status : "ausstehend",
        freigabeErforderlich: true,
        auftrag: klon(auftrag),
      };
    } catch {
      return fehler(BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR, "Freigabestatus konnte nicht abgerufen werden.");
    }
  }

  async function freigabeBestaetigen(eingabe) {
    const sperre = betriebsCheck();
    if (sperre) return sperre;
    if (!istObjekt(eingabe) || hatVerbotenenSchluessel(eingabe)) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe.");
    }
    const laden = await auftragLaden(eingabe.mandantId, eingabe.auftragId);
    if (!laden.ok) return laden.antwort;
    const { auftrag } = laden;
    if (auftrag.status !== BANK_STATUS.WARTET_AUF_FREIGABE) {
      return fehler(
        BANK_FEHLERCODES.BANK_AUFTRAG_STATUS_UNGUELTIG,
        `Freigabe im Status ${auftrag.status} nicht zulässig.`,
      );
    }
    if (eingabe.bestaetigungExplizit !== true) {
      return fehler(
        BANK_FEHLERCODES.BANK_FREIGABE_ERFORDERLICH,
        "Ausdrückliche persönliche Freigabebestätigung erforderlich (bestaetigungExplizit: true).",
      );
    }
    const akteur = textSauber(eingabe.bestaetigtDurch, 120);
    if (!akteur || enthaeltIban(akteur) || AUTOMATISCHE_AKTEURE.has(akteur.toLowerCase())) {
      return fehler(
        BANK_FEHLERCODES.BANK_FREIGABE_ERFORDERLICH,
        "Persönliche Kennung des Freigebenden erforderlich (keine automatische Systemfreigabe).",
      );
    }
    const token = textSauber(eingabe.freigabeToken, 256);
    if (!token || token.length < 8) {
      return fehler(BANK_FEHLERCODES.BANK_FREIGABE_ERFORDERLICH, "Gültiges freigabeToken (min. 8 Zeichen) erforderlich.");
    }
    const entscheidung = eingabe.entscheidung === undefined ? "freigeben" : eingabe.entscheidung;
    if (entscheidung !== "freigeben" && entscheidung !== "ablehnen") {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "entscheidung muss freigeben oder ablehnen sein.");
    }
    const grund = eingabe.grund !== undefined && eingabe.grund !== null ? (textSauber(eingabe.grund, 200) || "") : "";
    if (enthaeltIban(grund)) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "Freigabegrund darf keine Klartext-IBAN enthalten.");
    }

    const tokenHashKurz = createHash("sha256").update(token, "utf8").digest("hex").slice(0, 12);
    let bankAntwort;
    try {
      bankAntwort = await treiber.freigabeBestaetigen({
        auftragId: auftrag.auftragId,
        mandantId: auftrag.mandantId,
        bankReferenz: auftrag.bankReferenz,
        entscheidung,
        bestaetigtDurch: akteur,
        freigabeToken: token,
        ...(grund ? { grund } : {}),
      });
    } catch {
      return fehler(BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR, "Freigabebestätigung konnte nicht übermittelt werden.");
    }
    const zeit = jetztFn();
    if (!istObjekt(bankAntwort) || bankAntwort.ok !== true) {
      return fehler(BANK_FEHLERCODES.BANK_FREIGABE_ABGELEHNT, "Persönliche Freigabe wurde nicht akzeptiert.");
    }
    const zielStatus = entscheidung === "ablehnen"
      ? BANK_STATUS.ABGEWIESEN
      : (bankAntwort.status === BANK_STATUS.ABGESCHLOSSEN ? BANK_STATUS.ABGESCHLOSSEN : BANK_STATUS.FREIGEGEBEN);
    historieAnhaengen(auftrag, zielStatus, entscheidung === "ablehnen" ? "freigabe_abgelehnt" : "freigabe_bestaetigt", zeit, {
      bestaetigtDurch: akteur,
      tokenHashKurz,
      ...(grund ? { grund } : {}),
    });
    await speicher.setJSON(auftragKey(auftrag.auftragId), auftrag);
    protokolliere(entscheidung === "ablehnen" ? "freigabe_abgelehnt" : "freigabe_bestaetigt", {
      auftragId: auftrag.auftragId,
      mandantId: auftrag.mandantId,
      status: zielStatus,
    });
    return { ok: true, status: zielStatus, auftrag: klon(auftrag) };
  }

  async function uebertragungPruefen(eingabe) {
    const sperre = betriebsCheck();
    if (sperre) return sperre;
    if (!istObjekt(eingabe)) return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe.");
    const laden = await auftragLaden(eingabe.mandantId, eingabe.auftragId);
    if (!laden.ok) return laden.antwort;
    const { auftrag } = laden;
    if (auftrag.status !== BANK_STATUS.UEBERTRAGUNG_UNKLAR && auftrag.status !== BANK_STATUS.IN_UEBERTRAGUNG) {
      return {
        ok: true,
        status: auftrag.status,
        wiederholungErlaubt: false,
        auftrag: klon(auftrag),
      };
    }

    let bankStatus;
    try {
      bankStatus = await treiber.uebertragungStatusLesen({
        auftragId: auftrag.auftragId,
        mandantId: auftrag.mandantId,
        idempotenzHash: auftrag.idempotenzHash,
        bankReferenz: auftrag.bankReferenz,
      });
    } catch {
      const zErr = jetztFn();
      auftrag.letztePruefung = "unklar";
      auftrag.wiederholungErlaubt = false;
      historieAnhaengen(auftrag, BANK_STATUS.UEBERTRAGUNG_UNKLAR, "statuspruefung_fehlgeschlagen", zErr);
      await speicher.setJSON(auftragKey(auftrag.auftragId), auftrag);
      return fehler(BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR, "Statusprüfung fehlgeschlagen; kein automatischer Neuversand.");
    }

    const zeit = jetztFn();
    const s = istObjekt(bankStatus) && typeof bankStatus.status === "string" ? bankStatus.status : "unklar";
    if (s === "nicht_eingegangen") {
      auftrag.letztePruefung = "nicht_eingegangen";
      auftrag.wiederholungErlaubt = true;
      auftrag.geaendertAm = zeit;
      auftrag.verlauf.push({
        nr: auftrag.verlauf.length + 1,
        zeit,
        von: auftrag.status,
        zu: BANK_STATUS.UEBERTRAGUNG_UNKLAR,
        ereignis: "pruefung_nicht_eingegangen",
      });
      auftrag.status = BANK_STATUS.UEBERTRAGUNG_UNKLAR;
      await speicher.setJSON(auftragKey(auftrag.auftragId), auftrag);
      return { ok: true, status: auftrag.status, bankStatus: s, wiederholungErlaubt: true, auftrag: klon(auftrag) };
    }

    auftrag.wiederholungErlaubt = false;
    auftrag.letztePruefung = s;
    if (s === BANK_STATUS.WARTET_AUF_FREIGABE || s === BANK_STATUS.FREIGEGEBEN || s === BANK_STATUS.ABGESCHLOSSEN || s === BANK_STATUS.ABGEWIESEN) {
      if (typeof bankStatus.bankReferenz === "string" && bankStatus.bankReferenz.trim() && !STEUERZEICHEN_RE.test(bankStatus.bankReferenz)) {
        auftrag.bankReferenz = bankStatus.bankReferenz.trim().slice(0, 80);
      }
      historieAnhaengen(auftrag, s, "pruefung_aufgeloest", zeit);
      await speicher.setJSON(auftragKey(auftrag.auftragId), auftrag);
      return { ok: true, status: auftrag.status, bankStatus: s, wiederholungErlaubt: false, auftrag: klon(auftrag) };
    }

    historieAnhaengen(auftrag, BANK_STATUS.UEBERTRAGUNG_UNKLAR, "pruefung_weiterhin_unklar", zeit);
    await speicher.setJSON(auftragKey(auftrag.auftragId), auftrag);
    return { ok: true, status: auftrag.status, bankStatus: "unklar", wiederholungErlaubt: false, auftrag: klon(auftrag) };
  }

  async function wiederholen(eingabe) {
    const sperre = betriebsCheck();
    if (sperre) return sperre;
    if (!istObjekt(eingabe)) return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe.");
    const vorab = await auftragLaden(eingabe.mandantId, eingabe.auftragId);
    if (!vorab.ok) return vorab.antwort;

    const lKey = `bank:${modus}:lock:${vorab.auftrag.idempotenzHash}`;
    let lockErhalten = false;
    try {
      lockErhalten = await speicher.setJSONWennNeu(lKey, { auftragId: vorab.auftrag.auftragId, aktion: "wiederholen", zeit: jetztFn() });
    } catch {
      return fehler(BANK_FEHLERCODES.BANK_SPEICHER_FEHLER, "In-Flight-Sperre konnte nicht gesetzt werden.");
    }
    if (!lockErhalten) {
      return fehler(BANK_FEHLERCODES.BANK_IDEMPOTENZ_IN_BEARBEITUNG, "Wiederholung wird bereits übertragen.", { wiederholbar: true });
    }

    try {
      const laden = await auftragLaden(eingabe.mandantId, eingabe.auftragId);
      if (!laden.ok) return laden.antwort;
      const { auftrag } = laden;
      if (auftrag.status !== BANK_STATUS.UEBERTRAGUNG_UNKLAR || auftrag.wiederholungErlaubt !== true || auftrag.letztePruefung !== "nicht_eingegangen") {
        return fehler(
          BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR,
          "Wiederholung erst zulässig, nachdem uebertragungPruefen 'nicht_eingegangen' bestätigt hat.",
        );
      }

      const zeit = jetztFn();
      auftrag.wiederholungErlaubt = false;
      historieAnhaengen(auftrag, BANK_STATUS.IN_UEBERTRAGUNG, "wiederholung_gestartet", zeit);
      await speicher.setJSON(auftragKey(auftrag.auftragId), auftrag);

      let antwort;
      try {
        antwort = await treiber.einreichen({
          auftragId: auftrag.auftragId,
          mandantId: auftrag.mandantId,
          modus,
          idempotenzHash: auftrag.idempotenzHash,
          auftragsart: auftrag.auftragsart,
          betragCent: auftrag.betragCent,
          waehrung: auftrag.waehrung,
          anzahlTransaktionen: auftrag.anzahlTransaktionen,
          endeZuEndeId: auftrag.endeZuEndeId,
          ausfuehrungsDatum: auftrag.ausfuehrungsDatum,
          payloadHash: auftrag.payloadHash,
          erfordertFreigabe: auftrag.erfordertFreigabe,
        });
      } catch {
        historieAnhaengen(auftrag, BANK_STATUS.UEBERTRAGUNG_UNKLAR, "wiederholung_verbindungsabbruch", jetztFn());
        await speicher.setJSON(auftragKey(auftrag.auftragId), auftrag);
        return fehler(BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR, "Wiederholung abgebrochen; erneute Prüfung erforderlich.", { auftrag: klon(auftrag) });
      }

      const zEnde = jetztFn();
      if (!istObjekt(antwort) || antwort.ok !== true) {
        const ziel = antwort && antwort.eindeutigAbgelehnt === true ? BANK_STATUS.ABGEWIESEN : BANK_STATUS.UEBERTRAGUNG_UNKLAR;
        historieAnhaengen(auftrag, ziel, ziel === BANK_STATUS.ABGEWIESEN ? "bank_abweisung" : "antwort_unklar", zEnde);
        await speicher.setJSON(auftragKey(auftrag.auftragId), auftrag);
        return fehler(
          ziel === BANK_STATUS.ABGEWIESEN ? (antwort.code || "BANK_ABGEWIESEN") : BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR,
          "Wiederholung nicht erfolgreich.",
          { auftrag: klon(auftrag) },
        );
      }

      if (typeof antwort.bankReferenz === "string" && antwort.bankReferenz.trim() && !STEUERZEICHEN_RE.test(antwort.bankReferenz)) {
        auftrag.bankReferenz = antwort.bankReferenz.trim().slice(0, 80);
      }
      const veuGetrennt = (profil.veuModus || "getrennt_persoenlich") === "getrennt_persoenlich";
      const zielStatus = veuGetrennt || auftrag.erfordertFreigabe
        ? BANK_STATUS.WARTET_AUF_FREIGABE
        : BANK_STATUS.FREIGEGEBEN;
      historieAnhaengen(auftrag, zielStatus, "wiederholung_bestaetigt", zEnde);
      await speicher.setJSON(auftragKey(auftrag.auftragId), auftrag);
      return { ok: true, auftrag: klon(auftrag) };
    } catch {
      return fehler(BANK_FEHLERCODES.BANK_SPEICHER_FEHLER, "Auftrag konnte nicht sicher gespeichert werden.");
    } finally {
      await speicher.delete(lKey).catch(() => {});
    }
  }

  async function umsaetzeAbrufen(eingabe) {
    const sperre = betriebsCheck();
    if (sperre) return sperre;
    if (!istObjekt(eingabe) || hatVerbotenenSchluessel(eingabe)) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe.");
    }
    const mandantId = textSauber(eingabe.mandantId, 120);
    if (!mandantId || enthaeltIban(mandantId)) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId fehlt oder ist ungültig.");
    }
    const auftragsart = eingabe.auftragsart === undefined ? "C53" : textSauber(eingabe.auftragsart, 16);
    if (!auftragsart || !BANK_DOWNLOAD_ARTEN.includes(auftragsart) || !Object.hasOwn(EBICS_AUFTRAGSARTEN, auftragsart)) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "auftragsart muss ein gültiger Abruf-Auftrag sein (C52/C53/C54/CRZ/HAC/PTK).");
    }
    if (!datumGueltig(eingabe.vonDatum) || !datumGueltig(eingabe.bisDatum) || eingabe.vonDatum > eingabe.bisDatum) {
      return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "vonDatum und bisDatum müssen gültig sein (vonDatum <= bisDatum).");
    }
    let antwort;
    try {
      antwort = await treiber.umsaetzeHolen({
        mandantId,
        modus,
        auftragsart,
        vonDatum: eingabe.vonDatum,
        bisDatum: eingabe.bisDatum,
        cursor: typeof eingabe.cursor === "string" ? eingabe.cursor.slice(0, 128) : null,
      });
    } catch {
      return fehler(BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR, "Umsatzabruf fehlgeschlagen.");
    }
    if (!istObjekt(antwort) || antwort.ok !== true || !Array.isArray(antwort.eintraege)) {
      return fehler(BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR, "Umsatzabruf lieferte keine gültige Antwort.");
    }
    const eintraege = antwort.eintraege.map((e) => auditDetailsBereinigen(e));
    protokolliere("umsaetze_abgerufen", { mandantId, auftragsart, anzahl: eintraege.length });
    return {
      ok: true,
      auftragsart,
      anzahl: eintraege.length,
      eintraege,
      naechsterCursor: typeof antwort.naechsterCursor === "string" ? antwort.naechsterCursor : null,
    };
  }

  async function auftragLesen(eingabe) {
    if (!istObjekt(eingabe)) return fehler(BANK_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe.");
    const laden = await auftragLaden(eingabe.mandantId, eingabe.auftragId);
    if (!laden.ok) return laden.antwort;
    return { ok: true, auftrag: klon(laden.auftrag) };
  }

  return Object.freeze({
    anbieterId: `bank:${profil.profilId || "neutral"}`,
    modus,
    get einsatzbereit() { return einsatzbereit(); },
    get liveZahlungFreigegeben() { return liveZahlungFreigegeben(); },
    get buchungAktiv() { return buchungAktiv(); },
    auftragEinreichen,
    freigabeStatus,
    freigabeBestaetigen,
    uebertragungPruefen,
    wiederholen,
    umsaetzeAbrufen,
    auftragLesen,
    statusLesen: () => ({
      modus,
      einsatzbereit: einsatzbereit(),
      profilId: profil.profilId || "unbekannt",
      unbestaetigt: profil.unbestaetigt !== false,
      treiberId: treiberPruef && treiberPruef.ok ? treiberPruef.treiberId : null,
      protokoll: treiberPruef && treiberPruef.ok ? treiberPruef.protokoll : null,
      istTestTreiber: treiberPruef && treiberPruef.ok ? treiberPruef.istTestTreiber : null,
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      buchungAktiv: buchungAktiv(),
      persistenteIdempotenz: speicher.istPersistent,
      atomarerLock: speicher.atomarerLock,
    }),
  });
}
