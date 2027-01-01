/* ==========================================================================
   BE-18 / BE-19: API-Client & Prüfhelfer für Exportverlängerung und Fristen
   (IDs 04.04, 72)

   Verbindet die Oberfläche fail-closed mit den Backend-Wegen aus
   server/funktionen/daten.mjs und server/funktionen/zustellung.mjs:
     - GET  /api/vertraege
     - GET  /api/vertraege?raum=<r>&mandantId=<m>
     - POST /api/vertrag-aendern   (aktion: "exportverlaengerung")
     - GET  /zustellung/vertragsbenachrichtigungen?raum=<r>&mandantId=<m>

   Kein simulierter Erfolg, keine automatische Löschung, kein automatischer
   Versand. Die fachliche und rechtliche Prüfung bleibt allein auf dem Server.
   ========================================================================== */

import { sitzungsKopf } from "../../speicher.js";
import { grundUndHinweis, satzBei503 } from "../../lib/fehlertext.js";

export const EXPORT_VERLAENGERUNG_MAX_TAGE = 14;
export const EXPORT_VERLAENGERUNG_STATUS = Object.freeze(["gekuendigt", "vertragsende", "abwicklung"]);
export const EXPORT_REGULAER_TAGE = 30;
export const LOESCHZIEL_TAG = 60;

export const VERTRAG_STATUS_TEXT = Object.freeze({
  entwurf: "Entwurf",
  testbetrieb: "Testbetrieb",
  aktiv: "Aktiv",
  pausiert: "Pausiert",
  gekuendigt: "Gekündigt",
  vertragsende: "Vertragsende",
  abwicklung: "Abwicklung",
  pruefung: "Prüfung",
  abgeschlossen: "Abgeschlossen",
});

export const VERTRAGS_EREIGNIS_TEXT = Object.freeze({
  kuendigung_eingang: "Eingang der Kündigung",
  vertragsende: "Vertragsende",
  export_erinnerung_14: "Erinnerung Datenmitnahme (14 Tage vor Exportende)",
  export_erinnerung_3: "Erinnerung Datenmitnahme (3 Tage vor Exportende)",
  loeschung_vorwarnung_7: "Vorwarnung Löschziel (7 Tage vorher)",
  loeschung_bestaetigt: "Löschbestätigung (nur nach belegtem Vollzug)",
});

export const BENACHR_STATUS_TEXT = Object.freeze({
  geplant: "Geplant (kein Versand aktiv)",
  datum_fehlt: "Datum fehlt",
  gesperrt: "Gesperrt",
  kein_vollzug: "Kein Löschvollzug belegt",
  nicht_erreichbar: "Kanal nicht erreichbar",
  unzustellbar: "Unzustellbar (Betreibermeldung)",
  zugestellt: "Zugestellt",
});

export const BENACHR_ROLLE_TEXT = Object.freeze({
  hauptkontakt: "Hauptkontakt",
  vertretung: "Vertretung",
});

export const BENACHR_KANAL_TEXT = Object.freeze({
  mail: "E-Mail",
  in_app: "In-App",
});

const KENNUNG_RE = /^[A-Za-z0-9._-]{1,120}$/;
const VORGANG_ID_RE = /^k-[1-9]\d*-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}$/;
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const TAGE_GANZZAHL_RE = /^(?:0|[1-9]|1[0-4])$/;
const KEIN_NETZ_TEXT = "Keine Verbindung zum Server. Es wurde nichts geändert oder gespeichert.";

const VERTRAG_FEHLERCODES = Object.freeze({
  VERLAENGERUNG_BEREITS_ENTSCHIEDEN:
    "Für diesen Kündigungsvorgang wurde die einmalige Exportverlängerung bereits verbindlich entschieden (auch 0 Tage gelten als entschieden).",
  KEINE_KUENDIGUNG:
    "Eine Exportverlängerung ist nur mit gültigem Kündigungsvorgang im Status Gekündigt, Vertragsende oder Abwicklung zulässig.",
  VORGANG_ABWEICHUNG:
    "Die Kündigungsvorgangskennung stimmt nicht mehr mit dem aktuellen Vertragsstand überein. Bitte den Vertragsstand neu laden.",
  VERLAENGERUNG_TAGE:
    `Die Exportverlängerung darf nur als ganze Zahl zwischen 0 und ${EXPORT_VERLAENGERUNG_MAX_TAGE} Tagen angegeben werden.`,
  DATUM:
    "Das Entscheidungsdatum muss gültig sein, darf nicht in der Zukunft liegen und nicht vor dem letzten Historieneintrag.",
  VERMERK:
    "Begründung und Vermerk müssen 5 bis 200 Zeichen lang sein und dürfen keine E-Mail-Adressen (@) oder Steuerzeichen enthalten.",
  VERTRAG_UNGUELTIG:
    "Der gespeicherte Vertragsdatensatz ist nicht unversehrt. Es wurde nichts geändert.",
  KEIN_VERTRAG:
    "Für diesen Raum und Betrieb liegt noch kein Vertragsdatensatz vor.",
  BETRIEB_FEHLT:
    "Raum oder Betrieb wurden auf dem Server nicht gefunden.",
  QA_RAUM_VERWEIGERT:
    "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.",
  RAUM_UNLESBAR:
    "Der Datenraum ließ sich gerade nicht prüfen. Es wurde nichts geändert.",
  ANGABEN:
    "Die Angaben sind unvollständig oder enthalten unzulässige Felder.",
  DURCH:
    "Die Betreiberkennung fehlt oder ist ungültig.",
  BETRIEB:
    "Raum und Betrieb müssen gültige Kennungen sein.",
});

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Prüft eine neutrale Raum- oder Betriebskennung passend zu vertragsstatus.mjs. */
export const kennungGueltig = (x) => typeof x === "string" && KENNUNG_RE.test(x);

/** Prüft ein Kalenderdatum streng als JJJJ-MM-TT. */
export function datumGueltig(t) {
  if (typeof t !== "string" || !TAG_RE.test(t)) return false;
  const ms = Date.parse(`${t}T00:00:00Z`);
  if (!Number.isFinite(ms)) return false;
  return new Date(ms).toISOString().slice(0, 10) === t;
}

/** Prüft Begründung/Vermerk analog server/lib/vertragsstatus.mjs (vermerkGueltig). */
export function vermerkPruefen(v) {
  if (typeof v !== "string") return false;
  const trimmed = v.trim();
  if (trimmed.length < 5 || trimmed.length > 200) return false;
  if (v.includes("@")) return false;
  for (let i = 0; i < v.length; i += 1) {
    const code = v.charCodeAt(i);
    if (code < 32 || code === 127) return false;
  }
  return true;
}

/**
 * Ordnet die Sitzungsrolle für den BE-18/19-Bereich ein.
 * Rechte prüft verbindlich allein der Server; diese Einordnung steuert nur die Anzeige
 * und vermeidet unnötige 403-Aufrufe.
 * @param {any} sitz
 * @param {any} zugang
 * @returns {"betreiber" | "betreiber_ohne_2fa" | "leitung" | "eingeschraenkt"}
 */
export function exportverlaengerungSicht(sitz, zugang) {
  const s = istObjekt(sitz) ? sitz : {};
  const z = istObjekt(zugang) ? zugang : {};
  const demo = s.demo === true || z.demo === true;
  const sonder = s.nurSicherung === true || z.nurSicherung === true
    || s.intelligence === true || z.intelligence === true
    || s.platzhalter === true || z.platzhalter === true
    || s.support === true || z.support === true;
  if (demo || sonder) return "eingeschraenkt";

  const istBetreiber = s.rolle === "betreiber" || z.rolle === "betreiber";
  const zweifaktor = typeof s.zweifaktor === "boolean" ? s.zweifaktor : z.zweifaktor;
  if (istBetreiber) {
    return zweifaktor === true ? "betreiber" : "betreiber_ohne_2fa";
  }

  const personRolle = s.person && typeof s.person.rolle === "string" ? s.person.rolle : null;
  const zugangRolle = typeof s.zugangRolle === "string" ? s.zugangRolle : (typeof z.rolle === "string" ? z.rolle : null);
  if (personRolle === "leitung" || zugangRolle === "leitung" || zugangRolle === "kunde") {
    return "leitung";
  }
  return "eingeschraenkt";
}

/** Prüft, ob für den aktuellen Vorgang bereits eine Entscheidung in vertrag oder historie liegt. */
export function entscheidungVorhanden(vertrag, vorgangId) {
  if (!istObjekt(vertrag) || !vorgangId) return false;
  if (istObjekt(vertrag.exportVerlaengerung) && vertrag.exportVerlaengerung.vorgangId === vorgangId) {
    return true;
  }
  if (!Array.isArray(vertrag.historie)) return false;
  return vertrag.historie.some((e) => (
    istObjekt(e)
    && e.art === "exportverlaengerung"
    && istObjekt(e.exportVerlaengerung)
    && e.exportVerlaengerung.vorgangId === vorgangId
  ));
}

/** Letztes Historiendatum eines Vertragsdatensatzes (Untergrenze für `am`), falls vorhanden. */
export function letztesHistorienDatum(vertrag) {
  if (!istObjekt(vertrag) || !Array.isArray(vertrag.historie) || vertrag.historie.length === 0) return null;
  const letzte = vertrag.historie[vertrag.historie.length - 1];
  return istObjekt(letzte) && datumGueltig(letzte.am) ? letzte.am : null;
}

/**
 * Lokale Vorprüfung der Exportverlängerung vor dem Absenden (spart den Einmalcode bei Tippfehlern).
 * Die endgültige Prüfung liegt allein auf dem Server.
 */
export function exportverlaengerungEingabePruefen({ tage, grund, vermerk, am, vorgangId, heuteTag, minDatum }) {
  const tageText = String(tage ?? "").trim();
  if (!TAGE_GANZZAHL_RE.test(tageText)) {
    return { ok: false, fehler: VERTRAG_FEHLERCODES.VERLAENGERUNG_TAGE };
  }
  const tageNum = Number(tageText);
  if (!vermerkPruefen(grund)) {
    return { ok: false, fehler: "Bitte eine sachliche Begründung eingeben (5 bis 200 Zeichen, ohne @ oder Personenangaben)." };
  }
  const vermerkText = typeof vermerk === "string" ? vermerk.trim() : "";
  if (vermerkText && !vermerkPruefen(vermerkText)) {
    return { ok: false, fehler: "Der optionale Vermerk muss 5 bis 200 Zeichen lang sein (ohne @ oder Steuerzeichen)." };
  }
  const amText = typeof am === "string" ? am.trim() : "";
  if (amText) {
    if (!datumGueltig(amText)) {
      return { ok: false, fehler: "Bitte ein gültiges Entscheidungsdatum (JJJJ-MM-TT) angeben." };
    }
    if (datumGueltig(heuteTag) && amText > heuteTag) {
      return { ok: false, fehler: "Das Entscheidungsdatum darf nicht in der Zukunft liegen." };
    }
    if (datumGueltig(minDatum) && amText < minDatum) {
      return { ok: false, fehler: `Das Entscheidungsdatum darf nicht vor dem letzten Historieneintrag (${minDatum}) liegen.` };
    }
  }
  const vorgangText = typeof vorgangId === "string" ? vorgangId.trim() : "";
  if (vorgangText && !VORGANG_ID_RE.test(vorgangText)) {
    return { ok: false, fehler: VERTRAG_FEHLERCODES.VORGANG_ABWEICHUNG };
  }
  return {
    ok: true,
    werte: {
      tage: tageNum,
      grund: grund.trim(),
      ...(vermerkText ? { vermerk: vermerkText } : {}),
      ...(amText ? { am: amText } : {}),
      ...(vorgangText ? { vorgangId: vorgangText } : {}),
    },
  };
}

function fehlerTextAusAntwort(status, daten, kontext) {
  const code = istObjekt(daten) && typeof daten.code === "string" ? daten.code : null;
  const serverText = grundUndHinweis(daten);

  if (status === 503) {
    if (code === "VERTRAG_UNGUELTIG") return VERTRAG_FEHLERCODES.VERTRAG_UNGUELTIG;
    return satzBei503(status, daten)
      || "Der Dienst für Vertragsdaten und Exportverlängerung ist derzeit nicht verfügbar (503). Es wurde nichts geändert.";
  }

  if (status === 404) {
    if (kontext === "einzel" && code === "KEIN_VERTRAG") {
      return VERTRAG_FEHLERCODES.KEIN_VERTRAG;
    }
    if (kontext === "schreiben" && (code === "KEIN_VERTRAG" || code === "BETRIEB_FEHLT")) {
      return VERTRAG_FEHLERCODES[code];
    }
    if (kontext === "benachrichtigungen") {
      return "Der Status-Endpunkt für Vertragsbenachrichtigungen ist auf diesem Server nicht freigeschaltet oder noch nicht ausgerollt (404).";
    }
    return "Der Endpunkt für Vertragsdaten und Exportverlängerung ist auf diesem Server nicht freigeschaltet oder noch nicht ausgerollt (404).";
  }

  if (status === 401) {
    if (istObjekt(daten) && (daten.zweifaktor === "falsch" || daten.zweifaktor === "erforderlich")) {
      return serverText || "Der eingegebene Einmalcode ist ungültig oder bereits verbraucht. Bitte einen frischen Code eingeben.";
    }
    return serverText || "Die Anmeldung ist abgelaufen oder nicht mehr frisch. Bitte erneut anmelden.";
  }

  if (status === 403) {
    if (code && VERTRAG_FEHLERCODES[code]) return VERTRAG_FEHLERCODES[code];
    return serverText || "Zugriff verweigert (403). Diese Funktion ist nur für den Betreiber mit eingerichtetem zweitem Faktor freigegeben.";
  }

  if (status === 400 && kontext === "schreiben" && serverText && serverText.includes("aktion (") && !serverText.includes("exportverlaengerung")) {
    return "Dieser Serverstand unterstützt die Aktion „exportverlaengerung“ noch nicht (400). Es wurde nichts gespeichert.";
  }

  if (code && VERTRAG_FEHLERCODES[code]) return VERTRAG_FEHLERCODES[code];
  if (serverText) return serverText;
  return `Die Anfrage konnte nicht verarbeitet werden (Status ${status}). Es wurde nichts als gespeichert gewertet.`;
}

async function jsonAntwortLesen(res) {
  try {
    const roh = await res.json();
    return istObjekt(roh) ? roh : null;
  } catch {
    return null;
  }
}

async function apiAbruf(pfad, optionen, kontext, pruefeOk, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(pfad, optionen);
  } catch {
    return {
      ok: false,
      status: 0,
      code: "NETZ",
      nichtAusgerollt: false,
      keinVertrag: false,
      fehler: KEIN_NETZ_TEXT,
    };
  }
  const daten = await jsonAntwortLesen(res);
  const code = istObjekt(daten) && typeof daten.code === "string" ? daten.code : null;
  if (!res.ok) {
    const keinVertrag = res.status === 404 && code === "KEIN_VERTRAG";
    const betriebFehlt = res.status === 404 && kontext === "schreiben" && code === "BETRIEB_FEHLT";
    const nichtAusgerollt = res.status === 404 && !keinVertrag && !betriebFehlt;
    return {
      ok: false,
      status: res.status,
      code,
      nichtAusgerollt,
      keinVertrag,
      ...(istObjekt(daten) && daten.zweifaktor ? { zweifaktor: daten.zweifaktor } : {}),
      fehler: fehlerTextAusAntwort(res.status, daten, kontext),
    };
  }
  if (!daten || !pruefeOk(daten)) {
    return {
      ok: false,
      status: res.status,
      code: "ANTWORT_UNGUELTIG",
      nichtAusgerollt: false,
      keinVertrag: false,
      fehler: "Der Server hat eine unvollständige Antwort geliefert. Es wurde nichts übernommen oder als gespeichert gewertet.",
    };
  }
  return { ok: true, status: res.status, daten };
}

/** Lädt die Betreiber-Übersicht aller Vertragsdatensätze (GET /api/vertraege). */
export function vertraegeListeLaden(fetchImpl = fetch) {
  return apiAbruf(
    "/api/vertraege",
    { method: "GET", headers: sitzungsKopf() },
    "liste",
    (d) => Array.isArray(d.vertraege),
    fetchImpl,
  );
}

/** Lädt Vertragsstand, Fristen, `mitnahmeTermine` und `exportVerlaengerungZugriff` für genau einen Betrieb. */
export function vertragExportStandLaden({ raum, mandantId }, fetchImpl = fetch) {
  const r = String(raum ?? "").trim();
  const m = String(mandantId ?? "").trim();
  if (!kennungGueltig(r) || !kennungGueltig(m)) {
    return Promise.resolve({
      ok: false,
      status: 0,
      code: "ANGABEN",
      nichtAusgerollt: false,
      keinVertrag: false,
      fehler: "Bitte gültige Kennungen für Datenraum und Betrieb angeben.",
    });
  }
  const q = `raum=${encodeURIComponent(r)}&mandantId=${encodeURIComponent(m)}`;
  return apiAbruf(
    `/api/vertraege?${q}`,
    { method: "GET", headers: sitzungsKopf() },
    "einzel",
    (d) => istObjekt(d.vertrag),
    fetchImpl,
  );
}

/**
 * Speichert die einmalige BE-18/19-Exportverlängerung (0–14 ganze Tage) mit frischem 2FA-Code.
 * Sendet ausschließlich die serverseitig erlaubten Schlüssel.
 */
export function exportverlaengerungEntscheiden(eingabe, fetchImpl = fetch) {
  const r = String(eingabe && eingabe.raum ? eingabe.raum : "").trim();
  const m = String(eingabe && eingabe.mandantId ? eingabe.mandantId : "").trim();
  const code = String(eingabe && eingabe.zweifaktor ? eingabe.zweifaktor : "").trim();
  if (!kennungGueltig(r) || !kennungGueltig(m)) {
    return Promise.resolve({
      ok: false,
      status: 0,
      code: "ANGABEN",
      nichtAusgerollt: false,
      keinVertrag: false,
      fehler: "Bitte gültige Kennungen für Datenraum und Betrieb angeben.",
    });
  }
  if (!code) {
    return Promise.resolve({
      ok: false,
      status: 0,
      code: "ZWEIFAKTOR",
      nichtAusgerollt: false,
      keinVertrag: false,
      fehler: "Bitte zuerst einen frischen Code aus der Authenticator-App eingeben.",
    });
  }
  const pruefung = exportverlaengerungEingabePruefen(eingabe);
  if (!pruefung.ok) {
    return Promise.resolve({
      ok: false,
      status: 0,
      code: "ANGABEN",
      nichtAusgerollt: false,
      keinVertrag: false,
      fehler: pruefung.fehler,
    });
  }
  const rumpf = {
    aktion: "exportverlaengerung",
    raum: r,
    mandantId: m,
    ...pruefung.werte,
    zweifaktor: code,
  };
  return apiAbruf(
    "/api/vertrag-aendern",
    { method: "POST", headers: sitzungsKopf(), body: JSON.stringify(rumpf) },
    "schreiben",
    (d) => d.ok === true && istObjekt(d.vertrag),
    fetchImpl,
  );
}

/**
 * Rein lesender Status der 6 BE-18/19-Vertragsbenachrichtigungen
 * (GET /zustellung/vertragsbenachrichtigungen). Kein Versand, kein Löschlauf.
 */
export function vertragsBenachrichtigungenStatusLaden({ raum, mandantId }, fetchImpl = fetch) {
  const r = String(raum ?? "").trim();
  const m = String(mandantId ?? "").trim();
  if (!kennungGueltig(r) || !kennungGueltig(m)) {
    return Promise.resolve({
      ok: false,
      status: 0,
      code: "ANGABEN",
      nichtAusgerollt: false,
      keinVertrag: false,
      fehler: "Bitte gültige Kennungen für Datenraum und Betrieb angeben.",
    });
  }
  const q = `raum=${encodeURIComponent(r)}&mandantId=${encodeURIComponent(m)}`;
  return apiAbruf(
    `/zustellung/vertragsbenachrichtigungen?${q}`,
    { method: "GET", headers: sitzungsKopf() },
    "benachrichtigungen",
    (d) => Array.isArray(d.eintraege),
    fetchImpl,
  );
}
