/* ==========================================================================
   VERTRAGSSTATUS — Vertragsdatenmodell je Kundenbetrieb (W210, N-07 c) — BIBLIOTHEK, dunkel, ohne Oberfläche

   Betreiberentscheidung 06.12.2026, N-07 c: ein getrenntes, betreiberseitiges Vertragsmodell je Kundenbetrieb, NICHT in Dienst-
   plan- oder Beschäftigtendaten; mindestens Testbetrieb, aktiver Vertrag, Kündigung, Vertragsende, Abwicklung und Datenexport,
   Aufbewahrungs- und Löschprüfung, abgeschlossener Vorgang; später mit dem kaufmännischen Bereich der Betreiberkonsole
   verbindbar; das Vertragsende löst keine Löschung aus; die Frist S-9 bleibt eine rechtliche Prüfung.

   Ablageort (vertragsstatus-ablage.mjs): die Betreiberablage unter `vertrag:<raum>:<betrieb>`. Begründung: nicht im `kern:`-
   Bestand des Raums, also weder über /api/bestand lesbar (Leitung, Planung, Beschäftigte, Betriebsrat sehen nichts davon) noch
   vom Löschlauf, der Wiederherstellung eines Betriebs oder dem Schreibweg des Bestands berührt; der Betrieb kann sein
   Vertragsmodell nicht verändern. Das Modell trägt nur Kennungen von Raum und Betrieb, Status und Daten — keine Namen, keine
   Beschäftigtendaten, keine Anschrift (`kaufmaennischeRef` ist eine neutrale Kennung für die spätere Verbindung mit dem
   kaufmännischen Bereich).

   Status: testbetrieb → aktiv → gekuendigt → vertragsende → abwicklung → pruefung → abgeschlossen. Rückwege gibt es nur einen:
   eine Kündigung zurücknehmen (gekuendigt → aktiv). Ein Testbetrieb kann ohne Vertrag in die Abwicklung gehen.
   Die Historie ist nur anhängend und trägt eine Hashkette; die Datumsfelder werden aus ihr abgeleitet und beim Prüfen
   verglichen (Manipulationsanzeige, kein Schutz gegen einen Schreiber mit Zugriff auf die Ablage).

   KEINE Löschung: Ein Statuswechsel, auch der Abschluss, löscht nichts und löst nichts aus (LOESCHUNG_DURCH_VERTRAGSENDE = false,
   `folge`). Welche Frist nach dem Vertragsende gilt (S-9), ist eine rechtliche Prüfung; das Modell rechnet keine Frist.
   Rein: keine Ablage, keine Uhr (Stichtag kommt herein).
   ========================================================================== */
import { createHash } from "node:crypto";
import {
  ZWEITER_KONTAKTWEG_KANAELE,
  exportUebergabePruefen,
  pilotBetriebsKontaktePruefen,
} from "./betriebs-richtlinien.mjs";
import { EXPORT_BIS_TAG } from "./vertragsfristen.mjs";

export const VERTRAG_FORMAT = 1;
export const VERTRAG_FORMAT_ERWEITERT = 2;
export const VERTRAG_FORMAT_RICHTLINIE = 3;
export const VERTRAG_FORMAT_EXPORTVERLAENGERUNG = 4;
export const EXPORT_VERLAENGERUNG_MAX_TAGE = 14;
export const EXPORT_VERLAENGERUNG_STATUS = Object.freeze(["gekuendigt", "vertragsende", "abwicklung"]);
export const VERTRAG_EXPORT_AKTIV_STATUS = Object.freeze(["gekuendigt", "vertragsende", "abwicklung", "pruefung"]);
export const VERTRAG_STATUS = Object.freeze(["testbetrieb", "aktiv", "gekuendigt", "vertragsende", "abwicklung", "pruefung", "abgeschlossen"]);
export const VERTRAG_ZUSATZ_STATUS = Object.freeze(["entwurf", "pausiert"]);
export const VERTRAG_STATUS_ALLE = Object.freeze(["entwurf", "testbetrieb", "aktiv", "pausiert", "gekuendigt", "vertragsende", "abwicklung", "pruefung", "abgeschlossen"]);
export const VERTRAG_START_STATUS = Object.freeze(["entwurf", "testbetrieb"]);
export const LOESCHUNG_DURCH_VERTRAGSENDE = false;
export const VERTRAG_FELDER_OHNE_PERSONEN = true;
export const FRIST_S9_HINWEIS = "Das Vertragsende löst keine Löschung aus. Welche Frist danach gilt (S-9), ist eine rechtliche Prüfung und keine Festlegung dieses Modells.";

const UEBERGAENGE = Object.freeze({
  entwurf: ["testbetrieb", "aktiv", "abwicklung"],
  testbetrieb: ["aktiv", "pausiert", "abwicklung"],
  aktiv: ["pausiert", "gekuendigt"],
  pausiert: ["aktiv", "gekuendigt", "abwicklung"],
  gekuendigt: ["vertragsende", "aktiv"],
  vertragsende: ["abwicklung"],
  abwicklung: ["pruefung"],
  pruefung: ["abgeschlossen"],
  abgeschlossen: [],
});
const NULL_HASH = "0".repeat(64);
const KENNUNG = /^[A-Za-z0-9._-]{1,120}$/;
const DURCH = /^[A-Za-z0-9._:-]{1,80}$/;
const OBJEKT_KENNUNG = /^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const EINTRAG_ARTEN = Object.freeze(["status", "kennung", "gruendung"]);
const EINTRAG_ARTEN_V3 = Object.freeze(["status", "kennung", "gruendung", "richtlinie"]);
const EINTRAG_ARTEN_V4 = Object.freeze(["status", "kennung", "gruendung", "richtlinie", "exportverlaengerung"]);
const VORGANG_ID_RE = /^k-[1-9]\d*-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}$/;
const EXPORT_VERLAENGERUNG_SCHLUESSEL = [
  "vorgangId", "kuendigungAm", "vertragsendeAm", "tage", "genehmigtAm", "durch", "grund",
  "zugriffNurLesenExport", "keineAktivierung", "keineGebuehr", "keineAutomatischeVollausgabe",
];
const PILOT_RICHTLINIE_SCHLUESSEL = new Set([
  "fassung",
  "mandantId",
  "hauptkontakt",
  "vertretung",
  "vertragsempfaenger",
  "exportberechtigte",
  "loeschberechtigte",
  "zweiterKontaktwegKanal",
  "exportUebergabe",
]);
const tagGueltig = (t) => typeof t === "string" && TAG.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
/** Plausibilität (W215 Review G3): nicht vor 2000; Vertragsbeginn höchstens ein Jahr, Vertragsende (längere Laufzeiten) höchstens zwei Jahre nach heute. */
const GRENZE_FRUEH = "2000-01-01";
const plausibel = (/** @type {string} */ tag, /** @type {string} */ heute, jahre = 1) => {
  const [j, m, t] = heute.split("-").map(Number);
  const zielJahr = j + jahre;
  const grenzeSpaet = zielJahr > 9999
    ? "9999-12-31"
    : new Date(Date.UTC(zielJahr, m - 1, Math.min(t, new Date(Date.UTC(zielJahr, m, 0)).getUTCDate()))).toISOString().slice(0, 10);
  return tag >= GRENZE_FRUEH && tag <= grenzeSpaet;
};
const kennungGueltig = (k) => typeof k === "string" && KENNUNG.test(k) && !/^\.+$/.test(k);
const refGueltig = (r) => typeof r === "string" && DURCH.test(r) && !/^\.+$/.test(r);
const objektKennungGueltig = (k) => typeof k === "string" && OBJEKT_KENNUNG.test(k);
export const kennungNormalisieren = (/** @type {string} */ k) => k.trim().toLowerCase();
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const absage = (/** @type {string} */ code, /** @type {string} */ grund, status = 422) => /** @type {{ok: false, code: string, grund: string, status: number}} */ ({ ok: false, code, grund, status });

function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}
const hashEintrag = (e) => { const { hash: _h, ...rest } = e; void _h; return createHash("sha256").update(kanonisch(rest)).digest("hex"); };

/** Vermerk: optional, 5 bis 200 Zeichen, ohne Steuerzeichen, ohne Adresse (@). Namen lassen sich ohne Fehlalarme nicht erkennen
    (Review G4): „keine Personenangaben“ ist eine Pflicht der Erfassenden, die das Modell nicht erzwingt; Vermerke stehen nur in der Betreiberablage. */
const vermerkGueltig = (v) => typeof v === "string" && v.trim().length >= 5 && v.trim().length <= 200 && !v.includes("@")
  && ![...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);

const SCHLUESSEL_V1 = ["format", "raum", "mandantId", "status", "vertragsbeginn", "kuendigungAm", "vertragsendeAm", "exportAm", "pruefungAm", "abgeschlossenAm", "kaufmaennischeRef", "historie"];
const SCHLUESSEL_V2 = [...SCHLUESSEL_V1, "pausiertAm", "gruendungInVorbereitung", "kundenId", "vertragsId"];
const SCHLUESSEL_V3 = [...SCHLUESSEL_V2, "pilotRichtlinie"];
const SCHLUESSEL_V4 = [...SCHLUESSEL_V3, "exportVerlaengerung"];
const EINTRAG_V1 = ["nr", "von", "nach", "am", "durch", "vermerk", "beginn", "ende", "ref", "vorher", "hash"];
const EINTRAG_V2 = ["nr", "art", "von", "nach", "am", "durch", "vermerk", "beginn", "ende", "ref", "kundenId", "vertragsId", "gruendungInVorbereitung", "vorher", "hash"];
const EINTRAG_V3 = ["nr", "art", "von", "nach", "am", "durch", "vermerk", "beginn", "ende", "ref", "kundenId", "vertragsId", "gruendungInVorbereitung", "pilotRichtlinie", "vorher", "hash"];
const EINTRAG_V4 = [...EINTRAG_V3, "exportVerlaengerung"];
const gleich = (o, soll) => Object.keys(o).sort().join() === [...soll].sort().join();
const istEintragV2 = (e) => objekt(e) && Object.hasOwn(e, "art");
const istEintragV3 = (e) => objekt(e) && Object.hasOwn(e, "pilotRichtlinie");
const istEintragV4 = (e) => objekt(e) && Object.hasOwn(e, "exportVerlaengerung");

const VERBOTENE_GEHEIM_FELDER = new Set(["passwort", "password", "kennwort", "passphrase", "secret", "geheimnis", "token"]);
const MAX_GEHEIM_PRUEF_TIEFE = 16;

function hatVerboteneGeheimFelder(wert, gesehen = new WeakSet(), tiefe = 0) {
  if (!wert || typeof wert !== "object") return false;
  if (tiefe > MAX_GEHEIM_PRUEF_TIEFE) return true;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) return wert.some((x) => hatVerboteneGeheimFelder(x, gesehen, tiefe + 1));
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_GEHEIM_FELDER.has(k.toLowerCase()) || hatVerboteneGeheimFelder(wert[k], gesehen, tiefe + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Validiert und normiert optionale Pilot-Richtlinienfelder (Beschlüsse #28–#32).
 * Keine Klartext-Passwörter, keine unbekannten Felder, strikt mandantengebunden.
 * @param {any} roh @param {string} mandantId
 * @returns {{ ok: true, pilotRichtlinie: Record<string, any> } | { ok: false, code: string, grund: string, status: number }}
 */
export function pilotRichtlinieNormalisieren(roh, mandantId) {
  if (!objekt(roh)) return absage("RICHTLINIE_UNGUELTIG", "Die Pilot-Richtlinie fehlt oder ist ungültig.", 422);
  if (hatVerboteneGeheimFelder(roh)) {
    return absage("KLARTEXT_PASSWORT_VERBOTEN", "Passwörter oder Geheimnisse dürfen nicht in der Pilot-Richtlinie stehen.", 422);
  }
  if (Object.keys(roh).some((k) => !PILOT_RICHTLINIE_SCHLUESSEL.has(k))) {
    return absage("RICHTLINIE_UNGUELTIG", "Die Pilot-Richtlinie enthält unbekannte Angaben.", 422);
  }
  const { zweiterKontaktwegKanal, exportUebergabe, ...profilRoh } = roh;
  const pr = pilotBetriebsKontaktePruefen({ ...profilRoh, mandantId: profilRoh.mandantId ?? mandantId });
  if (!pr.ok) return absage("RICHTLINIE_UNGUELTIG", pr.fehler.join(" "), 422);
  if (pr.profil.mandantId !== mandantId) {
    return absage("MANDANT_ABWEICHUNG", "Die Pilot-Richtlinie passt nicht zu diesem Betrieb.", 422);
  }
  let zweiterKanal = null;
  if (zweiterKontaktwegKanal !== undefined && zweiterKontaktwegKanal !== null && zweiterKontaktwegKanal !== "") {
    if (typeof zweiterKontaktwegKanal !== "string") {
      return absage("RICHTLINIE_UNGUELTIG", "zweiterKontaktwegKanal ist ungültig.", 422);
    }
    const norm = zweiterKontaktwegKanal.trim().toLowerCase();
    if (!ZWEITER_KONTAKTWEG_KANAELE.includes(norm)) {
      return absage("RICHTLINIE_UNGUELTIG", "zweiterKontaktwegKanal ist ungültig.", 422);
    }
    zweiterKanal = norm;
  }
  const uebergabe = exportUebergabePruefen(exportUebergabe);
  if (!uebergabe.ok) {
    return absage(uebergabe.code || "RICHTLINIE_UNGUELTIG", uebergabe.fehler.join(" "), 422);
  }
  const kopie = JSON.parse(JSON.stringify(pr.profil));
  return {
    ok: true,
    pilotRichtlinie: {
      ...kopie,
      zweiterKontaktwegKanal: zweiterKanal,
      exportUebergabe: uebergabe.modus === "verschluesseltes_archiv"
        ? {
          modus: "verschluesseltes_archiv",
          bevorzugt: false,
          verschluesselung: uebergabe.verschluesselung,
          archivUebermittlungsKanal: uebergabe.archivUebermittlungsKanal,
          passwortUebermittlungsKanal: uebergabe.passwortUebermittlungsKanal,
          passwortGetrennterWeg: true,
        }
        : {
          modus: "centric_download",
          bevorzugt: true,
        },
    },
  };
}

/* Aus der Historie abgeleitete Felder (einzige Quelle der Datums-, Kennungs- und Statusfelder). */
function ableitenV1(historie) {
  const z = { status: null, vertragsbeginn: null, kuendigungAm: null, vertragsendeAm: null, exportAm: null, pruefungAm: null, abgeschlossenAm: null, kaufmaennischeRef: null };
  for (const e of historie) {
    z.status = e.nach;
    if (e.von === null) z.kaufmaennischeRef = e.ref;
    if (e.nach === "aktiv") { if (e.beginn) z.vertragsbeginn = e.beginn; if (e.von === "gekuendigt") { z.kuendigungAm = null; z.vertragsendeAm = null; } }
    if (e.nach === "gekuendigt") { z.kuendigungAm = e.am; z.vertragsendeAm = e.ende; }
    if (e.nach === "pruefung") z.exportAm = e.am;
    if (e.nach === "abgeschlossen") { z.pruefungAm = e.am; z.abgeschlossenAm = e.am; }
  }
  return z;
}
function ableitenV2(historie) {
  const z = {
    status: null,
    vertragsbeginn: null,
    kuendigungAm: null,
    vertragsendeAm: null,
    exportAm: null,
    pruefungAm: null,
    abgeschlossenAm: null,
    kaufmaennischeRef: null,
    pausiertAm: null,
    gruendungInVorbereitung: false,
    kundenId: null,
    vertragsId: null,
  };
  for (const e of historie) {
    const art = istEintragV2(e) ? e.art : "status";
    if (istEintragV2(e)) {
      z.kaufmaennischeRef = e.ref;
      z.kundenId = e.kundenId;
      z.vertragsId = e.vertragsId;
      z.gruendungInVorbereitung = e.gruendungInVorbereitung;
    } else if (e.von === null) {
      z.kaufmaennischeRef = e.ref;
    }
    if (art === "status") {
      z.status = e.nach;
      if (e.nach === "pausiert") z.pausiertAm = e.am;
      else if (e.von === "pausiert") z.pausiertAm = null;
      if (e.nach === "aktiv") {
        if (e.beginn) z.vertragsbeginn = e.beginn;
        if (e.von === "gekuendigt") { z.kuendigungAm = null; z.vertragsendeAm = null; }
      }
      if (e.nach === "gekuendigt") { z.kuendigungAm = e.am; z.vertragsendeAm = e.ende; }
      if (e.nach === "pruefung") z.exportAm = e.am;
      if (e.nach === "abgeschlossen") { z.pruefungAm = e.am; z.abgeschlossenAm = e.am; }
    }
  }
  return z;
}
function ableitenV3(historie) {
  const z = { ...ableitenV2(historie), pilotRichtlinie: null };
  for (const e of historie) {
    if (istEintragV3(e)) z.pilotRichtlinie = e.pilotRichtlinie;
  }
  return z;
}
function ableitenV4(historie) {
  const z = { ...ableitenV3(historie), exportVerlaengerung: null };
  for (const e of historie) {
    const art = istEintragV2(e) ? e.art : "status";
    if (art === "status" && e.nach === "aktiv" && e.von === "gekuendigt") {
      z.exportVerlaengerung = null;
    } else if (istEintragV4(e) && e.art === "exportverlaengerung") {
      z.exportVerlaengerung = e.exportVerlaengerung;
    }
  }
  return z;
}
const mitFeldernV1 = (raum, mandantId, historie) => ({ format: VERTRAG_FORMAT, raum, mandantId, ...ableitenV1(historie), historie });
const mitFeldernV2 = (raum, mandantId, historie) => ({ format: VERTRAG_FORMAT_ERWEITERT, raum, mandantId, ...ableitenV2(historie), historie });
const mitFeldernV3 = (raum, mandantId, historie) => ({ format: VERTRAG_FORMAT_RICHTLINIE, raum, mandantId, ...ableitenV3(historie), historie });
const mitFeldernV4 = (raum, mandantId, historie) => ({ format: VERTRAG_FORMAT_EXPORTVERLAENGERUNG, raum, mandantId, ...ableitenV4(historie), historie });

function exportVerlaengerungObjektGueltig(ev) {
  if (!objekt(ev) || !gleich(ev, EXPORT_VERLAENGERUNG_SCHLUESSEL)) return false;
  if (typeof ev.vorgangId !== "string" || !VORGANG_ID_RE.test(ev.vorgangId)) return false;
  if (!tagGueltig(ev.kuendigungAm) || !tagGueltig(ev.vertragsendeAm) || ev.kuendigungAm > ev.vertragsendeAm) return false;
  if (!Number.isInteger(ev.tage) || ev.tage < 0 || ev.tage > EXPORT_VERLAENGERUNG_MAX_TAGE) return false;
  if (!tagGueltig(ev.genehmigtAm) || typeof ev.durch !== "string" || !DURCH.test(ev.durch)) return false;
  if (!vermerkGueltig(ev.grund)) return false;
  if (ev.zugriffNurLesenExport !== true || ev.keineAktivierung !== true || ev.keineGebuehr !== true || ev.keineAutomatischeVollausgabe !== true) {
    return false;
  }
  return true;
}

/**
 * Eindeutige Kennung des aktuellen aktiven Kündigungsvorgangs (trennt auch wiederholte Kündigungen am selben Tag).
 * @param {any} v @returns {string|null}
 */
export function kuendigungsVorgangId(v) {
  if (!objekt(v) || !Array.isArray(v.historie) || !VERTRAG_EXPORT_AKTIV_STATUS.includes(v.status)) return null;
  if (!tagGueltig(v.kuendigungAm) || !tagGueltig(v.vertragsendeAm)) return null;
  let letzter = null;
  for (const e of v.historie) {
    if (!objekt(e)) continue;
    const art = istEintragV2(e) ? e.art : "status";
    if (art === "status" && e.nach === "gekuendigt") letzter = e;
    if (art === "status" && e.nach === "aktiv" && e.von === "gekuendigt") letzter = null;
  }
  if (!letzter || letzter.am !== v.kuendigungAm || letzter.ende !== v.vertragsendeAm) return null;
  return `k-${letzter.nr}-${letzter.am}-${letzter.ende}`;
}

function kennungWertPruefen(wert, pruefer, feldname) {
  if (wert === undefined || wert === null) return { ok: true, wert: null };
  if (typeof wert === "string" && pruefer(wert)) return { ok: true, wert };
  return absage("ANGABEN", `${feldname}: nur eine gültige neutrale Kennung.`, 400);
}

/**
 * Neuer Vertragsdatensatz. Ohne V2-Optionen wird strikt Format 1 im Status „testbetrieb“ erzeugt;
 * mit `kundenId`, `vertragsId`, `gruendungInVorbereitung` oder `startStatus` wird Format 2 angelegt;
 * mit `pilotRichtlinie` Format 3 (hashes die Pilot-Richtlinie in der Kette).
 * @param {{raum: string, mandantId: string, heute: string, durch: string, kaufmaennischeRef?: string|null, kundenId?: string|null, vertragsId?: string|null, gruendungInVorbereitung?: boolean, startStatus?: string, pilotRichtlinie?: any}} a
 */
export function vertragAnlegen(a) {
  if (!a || !kennungGueltig(a.raum) || !kennungGueltig(a.mandantId)) return absage("BETRIEB", "Raum und Betrieb: nur Kennungen.", 400);
  if (typeof a.durch !== "string" || !DURCH.test(a.durch)) return absage("DURCH", "Die Kennung des Betreibers fehlt.", 400);
  if (!tagGueltig(a.heute)) return absage("DATUM", "Kein gültiges Datum.", 400);
  const refP = kennungWertPruefen(a.kaufmaennischeRef, refGueltig, "kaufmaennischeRef");
  if (!refP.ok) return refP;
  const kundenP = kennungWertPruefen(a.kundenId, objektKennungGueltig, "kundenId");
  if (!kundenP.ok) return kundenP;
  const vertragsP = kennungWertPruefen(a.vertragsId, objektKennungGueltig, "vertragsId");
  if (!vertragsP.ok) return vertragsP;
  if (a.gruendungInVorbereitung !== undefined && typeof a.gruendungInVorbereitung !== "boolean")
    return absage("GRUENDUNG_STATUS", "gruendungInVorbereitung muss ein Wahrheitswert sein.", 400);
  if (a.startStatus !== undefined && (typeof a.startStatus !== "string" || !VERTRAG_START_STATUS.includes(a.startStatus)))
    return absage("STATUS", "Startstatus darf nur „entwurf“ oder „testbetrieb“ sein.", 400);
  const hatRichtlinie = a.pilotRichtlinie !== undefined && a.pilotRichtlinie !== null;
  const richtlinieP = hatRichtlinie ? pilotRichtlinieNormalisieren(a.pilotRichtlinie, a.mandantId) : null;
  if (richtlinieP && richtlinieP.ok === false) return richtlinieP;
  const istV2 = a.kundenId !== undefined || a.vertragsId !== undefined || a.gruendungInVorbereitung !== undefined || a.startStatus !== undefined;
  if (!istV2 && !hatRichtlinie) {
    const e0 = { nr: 1, von: null, nach: "testbetrieb", am: a.heute, durch: a.durch, vermerk: null, beginn: null, ende: null, ref: refP.wert, vorher: NULL_HASH };
    const historie = [{ ...e0, hash: hashEintrag(e0) }];
    return { ok: true, vertrag: mitFeldernV1(a.raum, a.mandantId, historie) };
  }
  const gruendung = a.gruendungInVorbereitung === true;
  const startStatus = a.startStatus ?? (gruendung ? "entwurf" : "testbetrieb");
  if (hatRichtlinie && richtlinieP && richtlinieP.ok === true) {
    const e0 = {
      nr: 1, art: "status", von: null, nach: startStatus, am: a.heute, durch: a.durch, vermerk: null,
      beginn: null, ende: null, ref: refP.wert, kundenId: kundenP.wert, vertragsId: vertragsP.wert,
      gruendungInVorbereitung: gruendung, pilotRichtlinie: richtlinieP.pilotRichtlinie, vorher: NULL_HASH,
    };
    const historie = [{ ...e0, hash: hashEintrag(e0) }];
    return { ok: true, vertrag: mitFeldernV3(a.raum, a.mandantId, historie) };
  }
  const e0 = {
    nr: 1, art: "status", von: null, nach: startStatus, am: a.heute, durch: a.durch, vermerk: null,
    beginn: null, ende: null, ref: refP.wert, kundenId: kundenP.wert, vertragsId: vertragsP.wert,
    gruendungInVorbereitung: gruendung, vorher: NULL_HASH,
  };
  const historie = [{ ...e0, hash: hashEintrag(e0) }];
  return { ok: true, vertrag: mitFeldernV2(a.raum, a.mandantId, historie) };
}

/**
 * Statuswechsel. Prüfreihenfolge (N04, fail-closed):
 *   1. Integrität des Bestandsdatensatzes (`vertragPruefen` → 503 `VERTRAG_UNGUELTIG` vor jeder Eingabeprüfung).
 *   2. Zielstatus (`400 STATUS`), erlaubter Übergang aus `UEBERGAENGE[v.status]` (`409 UEBERGANG`), Betreiberkennung (`400 DURCH`).
 *   3. Wahrheitswert `gruendungInVorbereitung` (`400 GRUENDUNG_STATUS`), Datum als strenger UTC-Kalendertag (`422 DATUM`:
 *      `am <= heute`, taggleiche Übergänge `am >= letzte.am` zulässig), Vermerk (`422 VERMERK`; `abgeschlossen` erzwingt
 *      Vermerk) und Gründungs-Gate bei `aktiv` (`409 GRUENDUNG_IN_VORBEREITUNG`).
 *   4. Übergangsspezifische Pflichtdaten (`vertragsbeginn`, `vertragsendeAm`, nicht vor Vertragsende).
 * Abgeleitete Kopffelder stammen ausschließlich aus `historie` (`ableitenV1`/`ableitenV2`); kein Wechsel löscht Daten.
 * @param {any} v
 * @param {{nach: any, am: string, heute: string, durch: string, vertragsbeginn?: string, vertragsendeAm?: string, vermerk?: string, gruendungInVorbereitung?: boolean}} a
 */
export function statusWechseln(v, a) {
  if (!vertragPruefen(v).ok) return absage("VERTRAG_UNGUELTIG", "Der Vertragsdatensatz ist nicht unversehrt.", 503);
  if (!a || typeof a.nach !== "string" || !VERTRAG_STATUS_ALLE.includes(a.nach)) return absage("STATUS", "Unbekannter Status.", 400);
  if (!UEBERGAENGE[v.status].includes(a.nach)) return absage("UEBERGANG", `Von „${v.status}“ nicht nach „${a.nach}“.`, 409);
  if (typeof a.durch !== "string" || !DURCH.test(a.durch)) return absage("DURCH", "Die Kennung des Betreibers fehlt.", 400);
  if (a.gruendungInVorbereitung !== undefined && typeof a.gruendungInVorbereitung !== "boolean")
    return absage("GRUENDUNG_STATUS", "gruendungInVorbereitung muss ein Wahrheitswert sein.", 400);
  const letzte = v.historie[v.historie.length - 1];
  if (!tagGueltig(a.am) || !tagGueltig(a.heute) || a.am > a.heute || a.am < letzte.am) return absage("DATUM", "Datum: gültig, nicht in der Zukunft, nicht vor dem letzten Eintrag.");
  if (a.vermerk !== undefined && a.vermerk !== null && !vermerkGueltig(a.vermerk)) return absage("VERMERK", "Vermerk: 5 bis 200 Zeichen, keine Adressen oder Personenangaben.");
  if (a.nach === "abgeschlossen" && !vermerkGueltig(a.vermerk)) return absage("VERMERK", "Der Abschluss verlangt den Vermerk der Aufbewahrungs- und Löschprüfung.");
  const gruendungGesperrt = v.gruendungInVorbereitung === true || a.gruendungInVorbereitung === true;
  if (a.nach === "aktiv" && gruendungGesperrt)
    return absage("GRUENDUNG_IN_VORBEREITUNG", "Gründung in Vorbereitung: Produktiv-Aktivierung ist gesperrt.", 409);
  let beginn = null, ende = null;
  if (a.nach === "aktiv" && !v.vertragsbeginn) {
    if (!tagGueltig(a.vertragsbeginn)) return absage("ANGABEN", "Der Vertragsbeginn fehlt.");
    if (!plausibel(a.vertragsbeginn, a.heute)) return absage("DATUM_UNPLAUSIBEL", "Der Vertragsbeginn liegt vor 2000 oder mehr als ein Jahr in der Zukunft.");
    beginn = a.vertragsbeginn;
  }
  if (a.nach === "gekuendigt") {
    if (!tagGueltig(a.vertragsendeAm) || a.vertragsendeAm < a.am) return absage("ANGABEN", "Das Vertragsende fehlt oder liegt vor der Kündigung.");
    if (!plausibel(a.vertragsendeAm, a.heute, 2) || (typeof v.vertragsbeginn === "string" && a.vertragsendeAm < v.vertragsbeginn))
      return absage("DATUM_UNPLAUSIBEL", "Das Vertragsende liegt vor dem Vertragsbeginn, vor 2000 oder mehr als zwei Jahre in der Zukunft.");
    ende = a.vertragsendeAm;
  }
  if (a.nach === "vertragsende" && (!tagGueltig(v.vertragsendeAm) || a.am < v.vertragsendeAm)) return absage("VERTRAGSENDE_NICHT_ERREICHT", "Das Vertragsende ist noch nicht erreicht; der Übergang darf nicht davor datiert sein.");
  if (v.format === VERTRAG_FORMAT_EXPORTVERLAENGERUNG) {
    const ext = (a.nach === "aktiv" && v.status === "gekuendigt") ? null : (v.exportVerlaengerung ?? null);
    const e0 = {
      nr: v.historie.length + 1, art: "status", von: v.status, nach: a.nach, am: a.am, durch: a.durch,
      vermerk: a.vermerk ? a.vermerk.trim() : null, beginn, ende,
      ref: v.kaufmaennischeRef ?? null, kundenId: v.kundenId ?? null, vertragsId: v.vertragsId ?? null,
      gruendungInVorbereitung: v.gruendungInVorbereitung === true, pilotRichtlinie: v.pilotRichtlinie ?? null,
      exportVerlaengerung: ext, vorher: letzte.hash,
    };
    const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
    return { ok: true, vertrag: mitFeldernV4(v.raum, v.mandantId, historie) };
  }
  if (v.format === VERTRAG_FORMAT_RICHTLINIE) {
    const e0 = {
      nr: v.historie.length + 1, art: "status", von: v.status, nach: a.nach, am: a.am, durch: a.durch,
      vermerk: a.vermerk ? a.vermerk.trim() : null, beginn, ende,
      ref: v.kaufmaennischeRef ?? null, kundenId: v.kundenId ?? null, vertragsId: v.vertragsId ?? null,
      gruendungInVorbereitung: v.gruendungInVorbereitung === true, pilotRichtlinie: v.pilotRichtlinie ?? null, vorher: letzte.hash,
    };
    const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
    return { ok: true, vertrag: mitFeldernV3(v.raum, v.mandantId, historie) };
  }
  const alsV2 = v.format === VERTRAG_FORMAT_ERWEITERT || !VERTRAG_STATUS.includes(a.nach);
  if (!alsV2) {
    const e0 = { nr: v.historie.length + 1, von: v.status, nach: a.nach, am: a.am, durch: a.durch, vermerk: a.vermerk ? a.vermerk.trim() : null, beginn, ende, ref: null, vorher: letzte.hash };
    const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
    return { ok: true, vertrag: mitFeldernV1(v.raum, v.mandantId, historie) };
  }
  const e0 = {
    nr: v.historie.length + 1, art: "status", von: v.status, nach: a.nach, am: a.am, durch: a.durch,
    vermerk: a.vermerk ? a.vermerk.trim() : null, beginn, ende,
    ref: v.kaufmaennischeRef ?? null, kundenId: v.kundenId ?? null, vertragsId: v.vertragsId ?? null,
    gruendungInVorbereitung: v.gruendungInVorbereitung === true, vorher: letzte.hash,
  };
  const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
  return { ok: true, vertrag: mitFeldernV2(v.raum, v.mandantId, historie) };
}

/**
 * Pflegt validierte Vertragskennungen (`kaufmaennischeRef`, `kundenId`, `vertragsId`) revisionssicher in der Hashkette.
 * @param {any} v
 * @param {{kaufmaennischeRef?: string|null, kundenId?: string|null, vertragsId?: string|null, am: string, heute: string, durch: string, vermerk: string}} a
 */
export function kennungenAktualisieren(v, a) {
  if (!vertragPruefen(v).ok) return absage("VERTRAG_UNGUELTIG", "Der Vertragsdatensatz ist nicht unversehrt.", 503);
  if (v.status === "abgeschlossen") return absage("UEBERGANG", "Abgeschlossene Verträge lassen sich nicht mehr ändern.", 409);
  if (!a || !objekt(a)) return absage("ANGABEN", "Die Angaben fehlen.", 400);
  if (typeof a.durch !== "string" || !DURCH.test(a.durch)) return absage("DURCH", "Die Kennung des Betreibers fehlt.", 400);
  const letzte = v.historie[v.historie.length - 1];
  if (!tagGueltig(a.am) || !tagGueltig(a.heute) || a.am > a.heute || a.am < letzte.am) return absage("DATUM", "Datum: gültig, nicht in der Zukunft, nicht vor dem letzten Eintrag.");
  if (!vermerkGueltig(a.vermerk)) return absage("VERMERK", "Die Kennungsänderung verlangt einen Vermerk (5 bis 200 Zeichen, keine Personenangaben).");
  const hatRef = Object.hasOwn(a, "kaufmaennischeRef") && a.kaufmaennischeRef !== undefined;
  const hatKunde = Object.hasOwn(a, "kundenId") && a.kundenId !== undefined;
  const hatVertrag = Object.hasOwn(a, "vertragsId") && a.vertragsId !== undefined;
  if (!hatRef && !hatKunde && !hatVertrag) return absage("ANGABEN", "Mindestens eine Kennung (kaufmaennischeRef, kundenId, vertragsId) muss angegeben werden.", 400);
  const refP = hatRef ? kennungWertPruefen(a.kaufmaennischeRef, refGueltig, "kaufmaennischeRef") : { ok: true, wert: v.kaufmaennischeRef ?? null };
  if (!refP.ok) return refP;
  const kundenP = hatKunde ? kennungWertPruefen(a.kundenId, objektKennungGueltig, "kundenId") : { ok: true, wert: v.kundenId ?? null };
  if (!kundenP.ok) return kundenP;
  const vertragsP = hatVertrag ? kennungWertPruefen(a.vertragsId, objektKennungGueltig, "vertragsId") : { ok: true, wert: v.vertragsId ?? null };
  if (!vertragsP.ok) return vertragsP;
  const geaendert = [];
  if (refP.wert !== (v.kaufmaennischeRef ?? null)) geaendert.push("kaufmaennischeRef");
  if (kundenP.wert !== (v.kundenId ?? null)) geaendert.push("kundenId");
  if (vertragsP.wert !== (v.vertragsId ?? null)) geaendert.push("vertragsId");
  if (!geaendert.length) return absage("UNVERAENDERT", "Keine Kennung hat sich geändert.");
  if (v.format === VERTRAG_FORMAT_EXPORTVERLAENGERUNG) {
    const e0 = {
      nr: v.historie.length + 1, art: "kennung", von: v.status, nach: v.status, am: a.am, durch: a.durch,
      vermerk: a.vermerk.trim(), beginn: null, ende: null,
      ref: refP.wert, kundenId: kundenP.wert, vertragsId: vertragsP.wert,
      gruendungInVorbereitung: v.gruendungInVorbereitung === true, pilotRichtlinie: v.pilotRichtlinie ?? null,
      exportVerlaengerung: v.exportVerlaengerung ?? null, vorher: letzte.hash,
    };
    const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
    return { ok: true, vertrag: mitFeldernV4(v.raum, v.mandantId, historie), geaendert };
  }
  if (v.format === VERTRAG_FORMAT_RICHTLINIE) {
    const e0 = {
      nr: v.historie.length + 1, art: "kennung", von: v.status, nach: v.status, am: a.am, durch: a.durch,
      vermerk: a.vermerk.trim(), beginn: null, ende: null,
      ref: refP.wert, kundenId: kundenP.wert, vertragsId: vertragsP.wert,
      gruendungInVorbereitung: v.gruendungInVorbereitung === true, pilotRichtlinie: v.pilotRichtlinie ?? null, vorher: letzte.hash,
    };
    const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
    return { ok: true, vertrag: mitFeldernV3(v.raum, v.mandantId, historie), geaendert };
  }
  const e0 = {
    nr: v.historie.length + 1, art: "kennung", von: v.status, nach: v.status, am: a.am, durch: a.durch,
    vermerk: a.vermerk.trim(), beginn: null, ende: null,
    ref: refP.wert, kundenId: kundenP.wert, vertragsId: vertragsP.wert,
    gruendungInVorbereitung: v.gruendungInVorbereitung === true, vorher: letzte.hash,
  };
  const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
  return { ok: true, vertrag: mitFeldernV2(v.raum, v.mandantId, historie), geaendert };
}

/**
 * Schaltet die Sperre `gruendungInVorbereitung` revisionssicher in der Hashkette.
 * Auf einem aktiven Vertrag darf die Sperre nicht nachträglich aktiviert werden (zuerst pausieren).
 * @param {any} v
 * @param {{gruendungInVorbereitung: boolean, am: string, heute: string, durch: string, vermerk: string}} a
 */
export function gruendungSetzen(v, a) {
  if (!vertragPruefen(v).ok) return absage("VERTRAG_UNGUELTIG", "Der Vertragsdatensatz ist nicht unversehrt.", 503);
  if (v.status === "abgeschlossen") return absage("UEBERGANG", "Abgeschlossene Verträge lassen sich nicht mehr ändern.", 409);
  if (!a || !objekt(a) || typeof a.gruendungInVorbereitung !== "boolean")
    return absage("GRUENDUNG_STATUS", "gruendungInVorbereitung muss ein Wahrheitswert sein.", 400);
  if (typeof a.durch !== "string" || !DURCH.test(a.durch)) return absage("DURCH", "Die Kennung des Betreibers fehlt.", 400);
  const letzte = v.historie[v.historie.length - 1];
  if (!tagGueltig(a.am) || !tagGueltig(a.heute) || a.am > a.heute || a.am < letzte.am) return absage("DATUM", "Datum: gültig, nicht in der Zukunft, nicht vor dem letzten Eintrag.");
  if (!vermerkGueltig(a.vermerk)) return absage("VERMERK", "Die Änderung von gruendungInVorbereitung verlangt einen Vermerk (5 bis 200 Zeichen, keine Personenangaben).");
  const aktuell = v.gruendungInVorbereitung === true;
  if (a.gruendungInVorbereitung === aktuell) return absage("UNVERAENDERT", "Der Status gruendungInVorbereitung ist unverändert.");
  if (a.gruendungInVorbereitung === true && v.status === "aktiv")
    return absage("GRUENDUNG_IN_VORBEREITUNG", "Ein aktiver Vertrag kann nicht auf Gründung in Vorbereitung gesetzt werden; zuerst pausieren.", 409);
  if (v.format === VERTRAG_FORMAT_EXPORTVERLAENGERUNG) {
    const e0 = {
      nr: v.historie.length + 1, art: "gruendung", von: v.status, nach: v.status, am: a.am, durch: a.durch,
      vermerk: a.vermerk.trim(), beginn: null, ende: null,
      ref: v.kaufmaennischeRef ?? null, kundenId: v.kundenId ?? null, vertragsId: v.vertragsId ?? null,
      gruendungInVorbereitung: a.gruendungInVorbereitung, pilotRichtlinie: v.pilotRichtlinie ?? null,
      exportVerlaengerung: v.exportVerlaengerung ?? null, vorher: letzte.hash,
    };
    const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
    return { ok: true, vertrag: mitFeldernV4(v.raum, v.mandantId, historie) };
  }
  if (v.format === VERTRAG_FORMAT_RICHTLINIE) {
    const e0 = {
      nr: v.historie.length + 1, art: "gruendung", von: v.status, nach: v.status, am: a.am, durch: a.durch,
      vermerk: a.vermerk.trim(), beginn: null, ende: null,
      ref: v.kaufmaennischeRef ?? null, kundenId: v.kundenId ?? null, vertragsId: v.vertragsId ?? null,
      gruendungInVorbereitung: a.gruendungInVorbereitung, pilotRichtlinie: v.pilotRichtlinie ?? null, vorher: letzte.hash,
    };
    const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
    return { ok: true, vertrag: mitFeldernV3(v.raum, v.mandantId, historie) };
  }
  const e0 = {
    nr: v.historie.length + 1, art: "gruendung", von: v.status, nach: v.status, am: a.am, durch: a.durch,
    vermerk: a.vermerk.trim(), beginn: null, ende: null,
    ref: v.kaufmaennischeRef ?? null, kundenId: v.kundenId ?? null, vertragsId: v.vertragsId ?? null,
    gruendungInVorbereitung: a.gruendungInVorbereitung, vorher: letzte.hash,
  };
  const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
  return { ok: true, vertrag: mitFeldernV2(v.raum, v.mandantId, historie) };
}

/**
 * Pflegt die Pilot-Richtlinie (Beschlüsse #28–#32) revisionssicher in der Hashkette (Format 3).
 * @param {any} v
 * @param {{pilotRichtlinie: any, am: string, heute: string, durch: string, vermerk: string}} a
 */
export function pilotRichtlinieSetzen(v, a) {
  if (!vertragPruefen(v).ok) return absage("VERTRAG_UNGUELTIG", "Der Vertragsdatensatz ist nicht unversehrt.", 503);
  if (v.status === "abgeschlossen") return absage("UEBERGANG", "Abgeschlossene Verträge lassen sich nicht mehr ändern.", 409);
  if (!a || !objekt(a)) return absage("ANGABEN", "Die Angaben fehlen.", 400);
  if (typeof a.durch !== "string" || !DURCH.test(a.durch)) return absage("DURCH", "Die Kennung des Betreibers fehlt.", 400);
  const letzte = v.historie[v.historie.length - 1];
  if (!tagGueltig(a.am) || !tagGueltig(a.heute) || a.am > a.heute || a.am < letzte.am) return absage("DATUM", "Datum: gültig, nicht in der Zukunft, nicht vor dem letzten Eintrag.");
  if (!vermerkGueltig(a.vermerk)) return absage("VERMERK", "Die Richtlinienänderung verlangt einen Vermerk (5 bis 200 Zeichen, keine Personenangaben).");
  const pr = pilotRichtlinieNormalisieren(a.pilotRichtlinie, v.mandantId);
  if (!pr.ok) return pr;
  if (kanonisch(v.pilotRichtlinie ?? null) === kanonisch(pr.pilotRichtlinie)) {
    return absage("UNVERAENDERT", "Die Pilot-Richtlinie ist unverändert.");
  }
  if (v.format === VERTRAG_FORMAT_EXPORTVERLAENGERUNG) {
    const e0 = {
      nr: v.historie.length + 1, art: "richtlinie", von: v.status, nach: v.status, am: a.am, durch: a.durch,
      vermerk: a.vermerk.trim(), beginn: null, ende: null,
      ref: v.kaufmaennischeRef ?? null, kundenId: v.kundenId ?? null, vertragsId: v.vertragsId ?? null,
      gruendungInVorbereitung: v.gruendungInVorbereitung === true, pilotRichtlinie: pr.pilotRichtlinie,
      exportVerlaengerung: v.exportVerlaengerung ?? null, vorher: letzte.hash,
    };
    const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
    return { ok: true, vertrag: mitFeldernV4(v.raum, v.mandantId, historie) };
  }
  const e0 = {
    nr: v.historie.length + 1, art: "richtlinie", von: v.status, nach: v.status, am: a.am, durch: a.durch,
    vermerk: a.vermerk.trim(), beginn: null, ende: null,
    ref: v.kaufmaennischeRef ?? null, kundenId: v.kundenId ?? null, vertragsId: v.vertragsId ?? null,
    gruendungInVorbereitung: v.gruendungInVorbereitung === true, pilotRichtlinie: pr.pilotRichtlinie, vorher: letzte.hash,
  };
  const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
  return { ok: true, vertrag: mitFeldernV3(v.raum, v.mandantId, historie) };
}

/**
 * BE-18/19: Einmalige, begründete Exportverlängerung (0–14 ganze Tage) mit personenbezogener
 * Betreiber-Entscheidung in der Hashkette (Format 4).
 * Streng auf Lesen + Export begrenzt: keine neue Aktivierung, keine Gebühr, keine automatische Vollausgabe.
 * @param {any} v
 * @param {{tage: number, grund: string, vorgangId?: string, am: string, heute: string, durch: string, vermerk?: string}} a
 */
export function exportVerlaengerungSetzen(v, a) {
  if (!vertragPruefen(v).ok) return absage("VERTRAG_UNGUELTIG", "Der Vertragsdatensatz ist nicht unversehrt.", 503);
  if (!a || !objekt(a)) return absage("ANGABEN", "Die Angaben fehlen.", 400);
  if (!EXPORT_VERLAENGERUNG_STATUS.includes(v.status)) {
    return absage("KEINE_KUENDIGUNG", `Exportverlängerung ist im Status „${v.status}“ nicht zulässig.`, 409);
  }
  const vorgangId = kuendigungsVorgangId(v);
  if (!vorgangId) return absage("KEINE_KUENDIGUNG", "Es liegt kein gültiger aktiver Kündigungsvorgang vor.", 409);
  if (a.vorgangId !== undefined && a.vorgangId !== null && a.vorgangId !== vorgangId) {
    return absage("VORGANG_ABWEICHUNG", "Die angegebene Kündigungsvorgangskennung passt nicht zum aktuellen Vorgang.", 409);
  }
  /* Einmalige Entscheidung je Kündigungsvorgang (auch bei 0 Tagen endgültig entschieden). */
  const bereitsEntschieden = v.historie.some((e) => istEintragV4(e) && e.art === "exportverlaengerung"
    && e.exportVerlaengerung && e.exportVerlaengerung.vorgangId === vorgangId);
  if (bereitsEntschieden || (v.exportVerlaengerung && v.exportVerlaengerung.vorgangId === vorgangId)) {
    return absage("VERLAENGERUNG_BEREITS_ENTSCHIEDEN", "Für diesen Kündigungsvorgang wurde die einmalige Exportverlängerung bereits entschieden.", 409);
  }
  if (typeof a.durch !== "string" || !DURCH.test(a.durch)) return absage("DURCH", "Die Kennung des Betreibers fehlt.", 400);
  if (!Number.isInteger(a.tage) || a.tage < 0 || a.tage > EXPORT_VERLAENGERUNG_MAX_TAGE) {
    return absage("VERLAENGERUNG_TAGE", `Exportverlängerung: nur ganze Tage von 0 bis ${EXPORT_VERLAENGERUNG_MAX_TAGE}.`, 422);
  }
  const letzte = v.historie[v.historie.length - 1];
  if (!tagGueltig(a.am) || !tagGueltig(a.heute) || a.am > a.heute || a.am < letzte.am) {
    return absage("DATUM", "Datum: gültig, nicht in der Zukunft, nicht vor dem letzten Eintrag.", 422);
  }
  if (!vermerkGueltig(a.grund)) {
    return absage("VERMERK", "Die Exportverlängerung verlangt eine Begründung (5 bis 200 Zeichen, keine Adressen oder Personenangaben).", 422);
  }
  const vermerk = a.vermerk === undefined || a.vermerk === null ? a.grund.trim() : a.vermerk;
  if (!vermerkGueltig(vermerk)) {
    return absage("VERMERK", "Vermerk: 5 bis 200 Zeichen, keine Adressen oder Personenangaben.", 422);
  }
  const exportVerlaengerung = {
    vorgangId,
    kuendigungAm: v.kuendigungAm,
    vertragsendeAm: v.vertragsendeAm,
    tage: a.tage,
    genehmigtAm: a.am,
    durch: a.durch,
    grund: a.grund.trim(),
    zugriffNurLesenExport: true,
    keineAktivierung: true,
    keineGebuehr: true,
    keineAutomatischeVollausgabe: true,
  };
  const e0 = {
    nr: v.historie.length + 1, art: "exportverlaengerung", von: v.status, nach: v.status, am: a.am, durch: a.durch,
    vermerk: vermerk.trim(), beginn: null, ende: null,
    ref: v.kaufmaennischeRef ?? null, kundenId: v.kundenId ?? null, vertragsId: v.vertragsId ?? null,
    gruendungInVorbereitung: v.gruendungInVorbereitung === true, pilotRichtlinie: v.pilotRichtlinie ?? null,
    exportVerlaengerung, vorher: letzte.hash,
  };
  const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
  return { ok: true, vertrag: mitFeldernV4(v.raum, v.mandantId, historie), exportVerlaengerung };
}

/**
 * Liefert ausschließlich bestätigte Verlängerungstage (0–14) des aktuellen, unversehrten Kündigungsvorgangs.
 * Fail-closed: Bei ungültigem Vertrag, fehlendem/abgewichenem Vorgang oder nach Abschluss → 0.
 * @param {any} v @returns {number}
 */
export function genehmigteExportVerlaengerungTage(v) {
  if (!objekt(v) || v.format !== VERTRAG_FORMAT_EXPORTVERLAENGERUNG) return 0;
  if (!vertragPruefen(v).ok) return 0;
  const vorgangId = kuendigungsVorgangId(v);
  if (!vorgangId || !VERTRAG_EXPORT_AKTIV_STATUS.includes(v.status)) return 0;
  const ev = v.exportVerlaengerung;
  if (!exportVerlaengerungObjektGueltig(ev) || ev.vorgangId !== vorgangId) return 0;
  return ev.tage;
}

/**
 * Strenge Zugriffsbeschreibung für den verlängerten Exportzeitraum (BE-18/19).
 * Keine neue Aktivierung, keine Gebühr, keine automatische Vollausgabe.
 * @param {any} v @param {string} heute JJJJ-MM-TT
 */
export function exportVerlaengerungZugriff(v, heute) {
  const tage = genehmigteExportVerlaengerungTage(v);
  if (!tagGueltig(heute) || !objekt(v) || !tagGueltig(v.vertragsendeAm) || !VERTRAG_EXPORT_AKTIV_STATUS.includes(v.status)) {
    return {
      imVerlaengertenExport: false,
      nurLesenUndExport: false,
      schreibGesperrt: false,
      neueAktivierungErlaubt: false,
      gebuehrZulaessig: false,
      automatischeVollausgabe: false,
      genehmigteTage: 0,
      exportEnde: null,
    };
  }
  const endeMs = Date.parse(`${v.vertragsendeAm}T00:00:00Z`);
  const regulaerEnde = new Date(endeMs + 30 * 86400000).toISOString().slice(0, 10);
  const exportEnde = new Date(endeMs + (30 + tage) * 86400000).toISOString().slice(0, 10);
  const imVerlaengertenExport = tage > 0 && heute > regulaerEnde && heute <= exportEnde;
  return {
    imVerlaengertenExport,
    nurLesenUndExport: imVerlaengertenExport,
    schreibGesperrt: imVerlaengertenExport,
    neueAktivierungErlaubt: false,
    gebuehrZulaessig: false,
    automatischeVollausgabe: false,
    genehmigteTage: tage,
    exportEnde,
  };
}

/**
 * Fail-closed Gate für Produktivabrechnung und Buchungen.
 * @param {any} v
 * @param {{gruendungInVorbereitung?: boolean}} [opt]
 * @returns {{ok: true} | {ok: false, code: string, grund: string, status: number}}
 */
export function abrechnungPruefen(v, opt = {}) {
  if (opt && opt.gruendungInVorbereitung !== undefined && typeof opt.gruendungInVorbereitung !== "boolean")
    return absage("GRUENDUNG_STATUS", "gruendungInVorbereitung muss ein Wahrheitswert sein.", 400);
  if (v === null || v === undefined)
    return absage("KEIN_LAUFENDER_VERTRAG", "Für diesen Betrieb ist kein laufender Vertrag erfasst.", 409);
  if (!vertragPruefen(v).ok)
    return absage("VERTRAG_UNGUELTIG", "Der Vertragsdatensatz ist nicht unversehrt.", 503);
  if (v.gruendungInVorbereitung === true || (opt && opt.gruendungInVorbereitung === true))
    return absage("GRUENDUNG_IN_VORBEREITUNG", "Gründung in Vorbereitung: Produktiv-Aktivierung und Abrechnung sind gesperrt.", 409);
  if (v.status !== "aktiv")
    return absage("KEIN_LAUFENDER_VERTRAG", `Abrechnung ist im Status „${v.status}“ nicht zulässig.`, 409);
  return { ok: true };
}

/** Ist der Datensatz unversehrt (Format, Kette, Übergänge, Invarianten, abgeleitete Felder)? @returns {{ok: true} | {ok: false, grund: string}} */
export function vertragPruefen(v) {
  const f = (/** @type {string} */ grund) => ({ ok: false, grund });
  if (!objekt(v) || !kennungGueltig(v.raum) || !kennungGueltig(v.mandantId)) return f("Aufbau");
  if (!Array.isArray(v.historie) || !v.historie.length) return f("Historie");
  if (v.format === VERTRAG_FORMAT) {
    if (!gleich(v, SCHLUESSEL_V1)) return f("Aufbau");
    let vorher = NULL_HASH, von = null, vorTag = "";
    for (const [i, e] of v.historie.entries()) {
      if (!objekt(e) || !gleich(e, EINTRAG_V1) || e.nr !== i + 1 || e.von !== von || !VERTRAG_STATUS.includes(e.nach) || e.vorher !== vorher || e.hash !== hashEintrag(e)) return f(`Eintrag ${i + 1}`);
      if (i === 0 ? e.nach !== "testbetrieb" : !UEBERGAENGE[von].includes(e.nach)) return f(`Übergang ${i + 1}`);
      if (!tagGueltig(e.am) || e.am < vorTag || typeof e.durch !== "string" || !DURCH.test(e.durch) || !(e.vermerk === null || vermerkGueltig(e.vermerk))) return f(`Angaben ${i + 1}`);
      if (!(e.beginn === null || tagGueltig(e.beginn)) || !(e.ende === null || tagGueltig(e.ende)) || !(e.ref === null || refGueltig(e.ref))) return f(`Daten ${i + 1}`);
      vorher = e.hash; von = e.nach; vorTag = e.am;
    }
    const soll = ableitenV1(v.historie);
    for (const k of Object.keys(soll)) if (kanonisch(v[k]) !== kanonisch(soll[k])) return f(`Feld ${k}`);
    return { ok: true };
  }
  if (v.format === VERTRAG_FORMAT_ERWEITERT) {
    if (!gleich(v, SCHLUESSEL_V2)) return f("Aufbau");
    let vorher = NULL_HASH, von = null, vorTag = "", gesehenV2 = false;
    let prevRef = null, prevKundenId = null, prevVertragsId = null, prevGruendung = false;
    for (const [i, e] of v.historie.entries()) {
      if (!objekt(e) || e.nr !== i + 1 || e.vorher !== vorher || e.hash !== hashEintrag(e)) return f(`Eintrag ${i + 1}`);
      if (!tagGueltig(e.am) || e.am < vorTag || typeof e.durch !== "string" || !DURCH.test(e.durch) || !(e.vermerk === null || vermerkGueltig(e.vermerk))) return f(`Angaben ${i + 1}`);
      if (!(e.beginn === null || tagGueltig(e.beginn)) || !(e.ende === null || tagGueltig(e.ende))) return f(`Daten ${i + 1}`);
      if (gleich(e, EINTRAG_V1)) {
        if (gesehenV2) return f(`Eintrag ${i + 1}`);
        if (e.von !== von || !VERTRAG_STATUS.includes(e.nach) || !(e.ref === null || refGueltig(e.ref))) return f(`Eintrag ${i + 1}`);
        if (i === 0 ? e.nach !== "testbetrieb" : !UEBERGAENGE[von].includes(e.nach)) return f(`Übergang ${i + 1}`);
        if (i === 0) prevRef = e.ref;
      } else if (gleich(e, EINTRAG_V2)) {
        gesehenV2 = true;
        if (!EINTRAG_ARTEN.includes(e.art)) return f(`Art ${i + 1}`);
        if (!(e.ref === null || refGueltig(e.ref)) || !(e.kundenId === null || objektKennungGueltig(e.kundenId)) || !(e.vertragsId === null || objektKennungGueltig(e.vertragsId)))
          return f(`Daten ${i + 1}`);
        if (typeof e.gruendungInVorbereitung !== "boolean") return f(`Daten ${i + 1}`);
        if (e.art === "status") {
          if (e.von !== von || !VERTRAG_STATUS_ALLE.includes(e.nach)) return f(`Eintrag ${i + 1}`);
          if (i === 0) {
            if (!VERTRAG_START_STATUS.includes(e.nach)) return f(`Übergang ${i + 1}`);
          } else {
            if (!UEBERGAENGE[von].includes(e.nach)) return f(`Übergang ${i + 1}`);
            if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId || e.gruendungInVorbereitung !== prevGruendung) return f(`Daten ${i + 1}`);
          }
          if (e.nach === "abgeschlossen" && !vermerkGueltig(e.vermerk)) return f(`Angaben ${i + 1}`);
          if (e.gruendungInVorbereitung === true && e.nach === "aktiv") return f(`Gründung ${i + 1}`);
        } else if (e.art === "kennung") {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.gruendungInVorbereitung !== prevGruendung) return f(`Daten ${i + 1}`);
          if (e.ref === prevRef && e.kundenId === prevKundenId && e.vertragsId === prevVertragsId) return f(`Daten ${i + 1}`);
        } else {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId || e.gruendungInVorbereitung === prevGruendung)
            return f(`Daten ${i + 1}`);
          if (e.gruendungInVorbereitung === true && e.nach === "aktiv") return f(`Gründung ${i + 1}`);
        }
        prevRef = e.ref; prevKundenId = e.kundenId; prevVertragsId = e.vertragsId; prevGruendung = e.gruendungInVorbereitung;
      } else {
        return f(`Eintrag ${i + 1}`);
      }
      vorher = e.hash; von = e.nach; vorTag = e.am;
    }
    if (!gesehenV2) return f("Aufbau");
    const soll = ableitenV2(v.historie);
    for (const k of Object.keys(soll)) if (kanonisch(v[k]) !== kanonisch(soll[k])) return f(`Feld ${k}`);
    if (v.gruendungInVorbereitung === true && v.status === "aktiv") return f("Gründung");
    return { ok: true };
  }
  if (v.format === VERTRAG_FORMAT_RICHTLINIE) {
    if (!gleich(v, SCHLUESSEL_V3)) return f("Aufbau");
    let vorher = NULL_HASH, von = null, vorTag = "", gesehenV2 = false, gesehenV3 = false;
    let prevRef = null, prevKundenId = null, prevVertragsId = null, prevGruendung = false, prevPilot = null;
    for (const [i, e] of v.historie.entries()) {
      if (!objekt(e) || e.nr !== i + 1 || e.vorher !== vorher || e.hash !== hashEintrag(e)) return f(`Eintrag ${i + 1}`);
      if (!tagGueltig(e.am) || e.am < vorTag || typeof e.durch !== "string" || !DURCH.test(e.durch) || !(e.vermerk === null || vermerkGueltig(e.vermerk))) return f(`Angaben ${i + 1}`);
      if (!(e.beginn === null || tagGueltig(e.beginn)) || !(e.ende === null || tagGueltig(e.ende))) return f(`Daten ${i + 1}`);
      if (gleich(e, EINTRAG_V1)) {
        if (gesehenV2 || gesehenV3) return f(`Eintrag ${i + 1}`);
        if (e.von !== von || !VERTRAG_STATUS.includes(e.nach) || !(e.ref === null || refGueltig(e.ref))) return f(`Eintrag ${i + 1}`);
        if (i === 0 ? e.nach !== "testbetrieb" : !UEBERGAENGE[von].includes(e.nach)) return f(`Übergang ${i + 1}`);
        if (i === 0) prevRef = e.ref;
      } else if (gleich(e, EINTRAG_V2)) {
        if (gesehenV3) return f(`Eintrag ${i + 1}`);
        gesehenV2 = true;
        if (!EINTRAG_ARTEN.includes(e.art)) return f(`Art ${i + 1}`);
        if (!(e.ref === null || refGueltig(e.ref)) || !(e.kundenId === null || objektKennungGueltig(e.kundenId)) || !(e.vertragsId === null || objektKennungGueltig(e.vertragsId)))
          return f(`Daten ${i + 1}`);
        if (typeof e.gruendungInVorbereitung !== "boolean") return f(`Daten ${i + 1}`);
        if (e.art === "status") {
          if (e.von !== von || !VERTRAG_STATUS_ALLE.includes(e.nach)) return f(`Eintrag ${i + 1}`);
          if (i === 0) {
            if (!VERTRAG_START_STATUS.includes(e.nach)) return f(`Übergang ${i + 1}`);
          } else {
            if (!UEBERGAENGE[von].includes(e.nach)) return f(`Übergang ${i + 1}`);
            if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId || e.gruendungInVorbereitung !== prevGruendung) return f(`Daten ${i + 1}`);
          }
          if (e.nach === "abgeschlossen" && !vermerkGueltig(e.vermerk)) return f(`Angaben ${i + 1}`);
          if (e.gruendungInVorbereitung === true && e.nach === "aktiv") return f(`Gründung ${i + 1}`);
        } else if (e.art === "kennung") {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.gruendungInVorbereitung !== prevGruendung) return f(`Daten ${i + 1}`);
          if (e.ref === prevRef && e.kundenId === prevKundenId && e.vertragsId === prevVertragsId) return f(`Daten ${i + 1}`);
        } else {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId || e.gruendungInVorbereitung === prevGruendung)
            return f(`Daten ${i + 1}`);
          if (e.gruendungInVorbereitung === true && e.nach === "aktiv") return f(`Gründung ${i + 1}`);
        }
        prevRef = e.ref; prevKundenId = e.kundenId; prevVertragsId = e.vertragsId; prevGruendung = e.gruendungInVorbereitung;
      } else if (gleich(e, EINTRAG_V3)) {
        gesehenV3 = true;
        if (!EINTRAG_ARTEN_V3.includes(e.art)) return f(`Art ${i + 1}`);
        if (!(e.ref === null || refGueltig(e.ref)) || !(e.kundenId === null || objektKennungGueltig(e.kundenId)) || !(e.vertragsId === null || objektKennungGueltig(e.vertragsId)))
          return f(`Daten ${i + 1}`);
        if (typeof e.gruendungInVorbereitung !== "boolean") return f(`Daten ${i + 1}`);
        if (e.pilotRichtlinie !== null) {
          const pr = pilotRichtlinieNormalisieren(e.pilotRichtlinie, v.mandantId);
          if (!pr.ok || kanonisch(pr.pilotRichtlinie) !== kanonisch(e.pilotRichtlinie)) return f(`Richtlinie ${i + 1}`);
        }
        if (e.art === "status") {
          if (e.von !== von || !VERTRAG_STATUS_ALLE.includes(e.nach)) return f(`Eintrag ${i + 1}`);
          if (i === 0) {
            if (!VERTRAG_START_STATUS.includes(e.nach)) return f(`Übergang ${i + 1}`);
          } else {
            if (!UEBERGAENGE[von].includes(e.nach)) return f(`Übergang ${i + 1}`);
            if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId
              || e.gruendungInVorbereitung !== prevGruendung || kanonisch(e.pilotRichtlinie) !== kanonisch(prevPilot)) return f(`Daten ${i + 1}`);
          }
          if (e.nach === "abgeschlossen" && !vermerkGueltig(e.vermerk)) return f(`Angaben ${i + 1}`);
          if (e.gruendungInVorbereitung === true && e.nach === "aktiv") return f(`Gründung ${i + 1}`);
        } else if (e.art === "kennung") {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.gruendungInVorbereitung !== prevGruendung || kanonisch(e.pilotRichtlinie) !== kanonisch(prevPilot)) return f(`Daten ${i + 1}`);
          if (e.ref === prevRef && e.kundenId === prevKundenId && e.vertragsId === prevVertragsId) return f(`Daten ${i + 1}`);
        } else if (e.art === "gruendung") {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId
            || e.gruendungInVorbereitung === prevGruendung || kanonisch(e.pilotRichtlinie) !== kanonisch(prevPilot))
            return f(`Daten ${i + 1}`);
          if (e.gruendungInVorbereitung === true && e.nach === "aktiv") return f(`Gründung ${i + 1}`);
        } else {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId
            || e.gruendungInVorbereitung !== prevGruendung || e.pilotRichtlinie === null
            || kanonisch(e.pilotRichtlinie) === kanonisch(prevPilot))
            return f(`Daten ${i + 1}`);
        }
        prevRef = e.ref; prevKundenId = e.kundenId; prevVertragsId = e.vertragsId;
        prevGruendung = e.gruendungInVorbereitung; prevPilot = e.pilotRichtlinie;
      } else {
        return f(`Eintrag ${i + 1}`);
      }
      vorher = e.hash; von = e.nach; vorTag = e.am;
    }
    if (!gesehenV3) return f("Aufbau");
    const soll = ableitenV3(v.historie);
    for (const k of Object.keys(soll)) if (kanonisch(v[k]) !== kanonisch(soll[k])) return f(`Feld ${k}`);
    if (v.gruendungInVorbereitung === true && v.status === "aktiv") return f("Gründung");
    return { ok: true };
  }
  if (v.format === VERTRAG_FORMAT_EXPORTVERLAENGERUNG) {
    if (!gleich(v, SCHLUESSEL_V4)) return f("Aufbau");
    let vorher = NULL_HASH, von = null, vorTag = "", gesehenV2 = false, gesehenV3 = false, gesehenV4 = false;
    let prevRef = null, prevKundenId = null, prevVertragsId = null, prevGruendung = false, prevPilot = null, prevExt = null;
    let aktiverVorgangId = null, aktiverKuendAm = null, aktiverEndeAm = null;
    const entschiedeneVorgaenge = new Set();
    for (const [i, e] of v.historie.entries()) {
      if (!objekt(e) || e.nr !== i + 1 || e.vorher !== vorher || e.hash !== hashEintrag(e)) return f(`Eintrag ${i + 1}`);
      if (!tagGueltig(e.am) || e.am < vorTag || typeof e.durch !== "string" || !DURCH.test(e.durch) || !(e.vermerk === null || vermerkGueltig(e.vermerk))) return f(`Angaben ${i + 1}`);
      if (!(e.beginn === null || tagGueltig(e.beginn)) || !(e.ende === null || tagGueltig(e.ende))) return f(`Daten ${i + 1}`);
      if (gleich(e, EINTRAG_V1)) {
        if (gesehenV2 || gesehenV3 || gesehenV4) return f(`Eintrag ${i + 1}`);
        if (e.von !== von || !VERTRAG_STATUS.includes(e.nach) || !(e.ref === null || refGueltig(e.ref))) return f(`Eintrag ${i + 1}`);
        if (i === 0 ? e.nach !== "testbetrieb" : !UEBERGAENGE[von].includes(e.nach)) return f(`Übergang ${i + 1}`);
        if (i === 0) prevRef = e.ref;
        if (e.nach === "gekuendigt") { aktiverVorgangId = `k-${e.nr}-${e.am}-${e.ende}`; aktiverKuendAm = e.am; aktiverEndeAm = e.ende; }
        if (e.nach === "aktiv" && e.von === "gekuendigt") { aktiverVorgangId = null; aktiverKuendAm = null; aktiverEndeAm = null; }
      } else if (gleich(e, EINTRAG_V2)) {
        if (gesehenV3 || gesehenV4) return f(`Eintrag ${i + 1}`);
        gesehenV2 = true;
        if (!EINTRAG_ARTEN.includes(e.art)) return f(`Art ${i + 1}`);
        if (!(e.ref === null || refGueltig(e.ref)) || !(e.kundenId === null || objektKennungGueltig(e.kundenId)) || !(e.vertragsId === null || objektKennungGueltig(e.vertragsId)))
          return f(`Daten ${i + 1}`);
        if (typeof e.gruendungInVorbereitung !== "boolean") return f(`Daten ${i + 1}`);
        if (e.art === "status") {
          if (e.von !== von || !VERTRAG_STATUS_ALLE.includes(e.nach)) return f(`Eintrag ${i + 1}`);
          if (i === 0) {
            if (!VERTRAG_START_STATUS.includes(e.nach)) return f(`Übergang ${i + 1}`);
          } else {
            if (!UEBERGAENGE[von].includes(e.nach)) return f(`Übergang ${i + 1}`);
            if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId || e.gruendungInVorbereitung !== prevGruendung) return f(`Daten ${i + 1}`);
          }
          if (e.nach === "abgeschlossen" && !vermerkGueltig(e.vermerk)) return f(`Angaben ${i + 1}`);
          if (e.gruendungInVorbereitung === true && e.nach === "aktiv") return f(`Gründung ${i + 1}`);
          if (e.nach === "gekuendigt") { aktiverVorgangId = `k-${e.nr}-${e.am}-${e.ende}`; aktiverKuendAm = e.am; aktiverEndeAm = e.ende; }
          if (e.nach === "aktiv" && e.von === "gekuendigt") { aktiverVorgangId = null; aktiverKuendAm = null; aktiverEndeAm = null; }
        } else if (e.art === "kennung") {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.gruendungInVorbereitung !== prevGruendung) return f(`Daten ${i + 1}`);
          if (e.ref === prevRef && e.kundenId === prevKundenId && e.vertragsId === prevVertragsId) return f(`Daten ${i + 1}`);
        } else {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId || e.gruendungInVorbereitung === prevGruendung)
            return f(`Daten ${i + 1}`);
          if (e.gruendungInVorbereitung === true && e.nach === "aktiv") return f(`Gründung ${i + 1}`);
        }
        prevRef = e.ref; prevKundenId = e.kundenId; prevVertragsId = e.vertragsId; prevGruendung = e.gruendungInVorbereitung;
      } else if (gleich(e, EINTRAG_V3)) {
        if (gesehenV4) return f(`Eintrag ${i + 1}`);
        gesehenV3 = true;
        if (!EINTRAG_ARTEN_V3.includes(e.art)) return f(`Art ${i + 1}`);
        if (!(e.ref === null || refGueltig(e.ref)) || !(e.kundenId === null || objektKennungGueltig(e.kundenId)) || !(e.vertragsId === null || objektKennungGueltig(e.vertragsId)))
          return f(`Daten ${i + 1}`);
        if (typeof e.gruendungInVorbereitung !== "boolean") return f(`Daten ${i + 1}`);
        if (e.pilotRichtlinie !== null) {
          const pr = pilotRichtlinieNormalisieren(e.pilotRichtlinie, v.mandantId);
          if (!pr.ok || kanonisch(pr.pilotRichtlinie) !== kanonisch(e.pilotRichtlinie)) return f(`Richtlinie ${i + 1}`);
        }
        if (e.art === "status") {
          if (e.von !== von || !VERTRAG_STATUS_ALLE.includes(e.nach)) return f(`Eintrag ${i + 1}`);
          if (i === 0) {
            if (!VERTRAG_START_STATUS.includes(e.nach)) return f(`Übergang ${i + 1}`);
          } else {
            if (!UEBERGAENGE[von].includes(e.nach)) return f(`Übergang ${i + 1}`);
            if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId
              || e.gruendungInVorbereitung !== prevGruendung || kanonisch(e.pilotRichtlinie) !== kanonisch(prevPilot)) return f(`Daten ${i + 1}`);
          }
          if (e.nach === "abgeschlossen" && !vermerkGueltig(e.vermerk)) return f(`Angaben ${i + 1}`);
          if (e.gruendungInVorbereitung === true && e.nach === "aktiv") return f(`Gründung ${i + 1}`);
          if (e.nach === "gekuendigt") { aktiverVorgangId = `k-${e.nr}-${e.am}-${e.ende}`; aktiverKuendAm = e.am; aktiverEndeAm = e.ende; }
          if (e.nach === "aktiv" && e.von === "gekuendigt") { aktiverVorgangId = null; aktiverKuendAm = null; aktiverEndeAm = null; }
        } else if (e.art === "kennung") {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.gruendungInVorbereitung !== prevGruendung || kanonisch(e.pilotRichtlinie) !== kanonisch(prevPilot)) return f(`Daten ${i + 1}`);
          if (e.ref === prevRef && e.kundenId === prevKundenId && e.vertragsId === prevVertragsId) return f(`Daten ${i + 1}`);
        } else if (e.art === "gruendung") {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId
            || e.gruendungInVorbereitung === prevGruendung || kanonisch(e.pilotRichtlinie) !== kanonisch(prevPilot))
            return f(`Daten ${i + 1}`);
          if (e.gruendungInVorbereitung === true && e.nach === "aktiv") return f(`Gründung ${i + 1}`);
        } else {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId
            || e.gruendungInVorbereitung !== prevGruendung || e.pilotRichtlinie === null
            || kanonisch(e.pilotRichtlinie) === kanonisch(prevPilot))
            return f(`Daten ${i + 1}`);
        }
        prevRef = e.ref; prevKundenId = e.kundenId; prevVertragsId = e.vertragsId;
        prevGruendung = e.gruendungInVorbereitung; prevPilot = e.pilotRichtlinie;
      } else if (gleich(e, EINTRAG_V4)) {
        gesehenV4 = true;
        if (!EINTRAG_ARTEN_V4.includes(e.art)) return f(`Art ${i + 1}`);
        if (!(e.ref === null || refGueltig(e.ref)) || !(e.kundenId === null || objektKennungGueltig(e.kundenId)) || !(e.vertragsId === null || objektKennungGueltig(e.vertragsId)))
          return f(`Daten ${i + 1}`);
        if (typeof e.gruendungInVorbereitung !== "boolean") return f(`Daten ${i + 1}`);
        if (e.pilotRichtlinie !== null) {
          const pr = pilotRichtlinieNormalisieren(e.pilotRichtlinie, v.mandantId);
          if (!pr.ok || kanonisch(pr.pilotRichtlinie) !== kanonisch(e.pilotRichtlinie)) return f(`Richtlinie ${i + 1}`);
        }
        if (e.exportVerlaengerung !== null && !exportVerlaengerungObjektGueltig(e.exportVerlaengerung)) {
          return f(`Exportverlängerung ${i + 1}`);
        }
        if (e.art === "status") {
          if (e.von !== von || !VERTRAG_STATUS_ALLE.includes(e.nach)) return f(`Eintrag ${i + 1}`);
          if (i === 0) return f(`Übergang ${i + 1}`);
          if (!UEBERGAENGE[von].includes(e.nach)) return f(`Übergang ${i + 1}`);
          const sollExt = (e.nach === "aktiv" && e.von === "gekuendigt") ? null : prevExt;
          if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId
            || e.gruendungInVorbereitung !== prevGruendung || kanonisch(e.pilotRichtlinie) !== kanonisch(prevPilot)
            || kanonisch(e.exportVerlaengerung) !== kanonisch(sollExt)) return f(`Daten ${i + 1}`);
          if (e.nach === "abgeschlossen" && !vermerkGueltig(e.vermerk)) return f(`Angaben ${i + 1}`);
          if (e.gruendungInVorbereitung === true && e.nach === "aktiv") return f(`Gründung ${i + 1}`);
          if (e.nach === "gekuendigt") { aktiverVorgangId = `k-${e.nr}-${e.am}-${e.ende}`; aktiverKuendAm = e.am; aktiverEndeAm = e.ende; }
          if (e.nach === "aktiv" && e.von === "gekuendigt") { aktiverVorgangId = null; aktiverKuendAm = null; aktiverEndeAm = null; }
        } else if (e.art === "kennung") {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.gruendungInVorbereitung !== prevGruendung || kanonisch(e.pilotRichtlinie) !== kanonisch(prevPilot)
            || kanonisch(e.exportVerlaengerung) !== kanonisch(prevExt)) return f(`Daten ${i + 1}`);
          if (e.ref === prevRef && e.kundenId === prevKundenId && e.vertragsId === prevVertragsId) return f(`Daten ${i + 1}`);
        } else if (e.art === "gruendung") {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId
            || e.gruendungInVorbereitung === prevGruendung || kanonisch(e.pilotRichtlinie) !== kanonisch(prevPilot)
            || kanonisch(e.exportVerlaengerung) !== kanonisch(prevExt))
            return f(`Daten ${i + 1}`);
          if (e.gruendungInVorbereitung === true && e.nach === "aktiv") return f(`Gründung ${i + 1}`);
        } else if (e.art === "richtlinie") {
          if (i === 0 || von === "abgeschlossen" || e.von !== von || e.nach !== von || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId
            || e.gruendungInVorbereitung !== prevGruendung || e.pilotRichtlinie === null
            || kanonisch(e.pilotRichtlinie) === kanonisch(prevPilot)
            || kanonisch(e.exportVerlaengerung) !== kanonisch(prevExt))
            return f(`Daten ${i + 1}`);
        } else {
          if (i === 0 || !EXPORT_VERLAENGERUNG_STATUS.includes(von) || e.von !== von || e.nach !== von
            || e.beginn !== null || e.ende !== null || !vermerkGueltig(e.vermerk))
            return f(`Eintrag ${i + 1}`);
          if (e.ref !== prevRef || e.kundenId !== prevKundenId || e.vertragsId !== prevVertragsId
            || e.gruendungInVorbereitung !== prevGruendung || kanonisch(e.pilotRichtlinie) !== kanonisch(prevPilot))
            return f(`Daten ${i + 1}`);
          if (e.exportVerlaengerung === null || !aktiverVorgangId) return f(`Exportverlängerung ${i + 1}`);
          if (e.exportVerlaengerung.vorgangId !== aktiverVorgangId
            || e.exportVerlaengerung.kuendigungAm !== aktiverKuendAm
            || e.exportVerlaengerung.vertragsendeAm !== aktiverEndeAm
            || e.exportVerlaengerung.genehmigtAm !== e.am
            || e.exportVerlaengerung.durch !== e.durch) {
            return f(`Exportverlängerung ${i + 1}`);
          }
          if (entschiedeneVorgaenge.has(e.exportVerlaengerung.vorgangId)) return f(`Exportverlängerung doppelt ${i + 1}`);
          entschiedeneVorgaenge.add(e.exportVerlaengerung.vorgangId);
        }
        prevRef = e.ref; prevKundenId = e.kundenId; prevVertragsId = e.vertragsId;
        prevGruendung = e.gruendungInVorbereitung; prevPilot = e.pilotRichtlinie; prevExt = e.exportVerlaengerung;
      } else {
        return f(`Eintrag ${i + 1}`);
      }
      vorher = e.hash; von = e.nach; vorTag = e.am;
    }
    if (!gesehenV4) return f("Aufbau");
    const soll = ableitenV4(v.historie);
    for (const k of Object.keys(soll)) if (kanonisch(v[k]) !== kanonisch(soll[k])) return f(`Feld ${k}`);
    if (v.gruendungInVorbereitung === true && v.status === "aktiv") return f("Gründung");
    return { ok: true };
  }
  return f("Aufbau");
}

const EXPORT_FENSTER_LESEN_ROLLEN = Object.freeze(["leitung", "planer", "betriebsrat", "kunde"]);
const EXPORT_FENSTER_BERICHT_ROLLEN = Object.freeze(["leitung", "planer", "betriebsrat", "kunde"]);
const EXPORT_FENSTER_EXPORT_ROLLEN = Object.freeze(["leitung", "kunde"]);

/**
 * § 12 (Technischer Abgleich § 4): Zentrale, reine Zugriffsentscheidung nach Vertragsende.
 * Prüft Zielbetrieb, Rolle, fachlichen Zweck, Quelle der Berechtigung und Europe/Berlin-Kalendertag.
 * Trennt sauber zwischen:
 *   - ausgenommenen Pfaden (Abmeldung, Betreiber, Demo, automatische Server-Sicherung),
 *   - unlesbarem Vertrag / unlesbarem oder fehlendem Anker (`503 VERTRAG_UNLESBAR`, fail-closed, nie Löschen),
 *   - fehlendem Altvertrag (`altvertrag_fehlt`),
 *   - abgeschlossenem Vertrag (`403 VERTRAG_ABGESCHLOSSEN`),
 *   - zurückgenommener Kündigung / laufendem Vertrag (`laufend`, `kuendigung_zurueckgenommen`),
 *   - Exportfenster ab Folgetag nach `vertragsendeAm` bis einschließlich `vertragsendeAm + 30 + genehmigteTage`
 *     (nur individuell berechtigtes Lesen/Exportieren; ein offener Antrag verlängert nichts),
 *   - abgelaufenem Exportfenster (`403 VERTRAGSENDE_EXPORT_BEENDET`).
 * Vertragsende und Zahlungsverzug bleiben strikt getrennt.
 *
 * @param {{
 *   vertragLesung?: any,
 *   raum?: string,
 *   mandantId?: string,
 *   rolle?: string,
 *   zweck?: string,
 *   quelle?: string,
 *   heute?: string,
 *   nurSicherung?: boolean,
 *   demo?: boolean,
 *   sonderZugang?: boolean,
 *   exportBerechtigt?: boolean,
 *   schalterAn?: boolean,
 * }} eingabe
 */
export function vertragszugriffPruefen(eingabe) {
  const a = objekt(eingabe) ? eingabe : {};
  const zweck = typeof a.zweck === "string" ? a.zweck : "";
  const quelle = typeof a.quelle === "string" ? a.quelle : "sitzung";
  const rolle = typeof a.rolle === "string" ? a.rolle : "";
  const nurSicherung = a.nurSicherung === true;
  const demo = a.demo === true;
  const sonderZugang = a.sonderZugang === true;
  const schalterAn = a.schalterAn !== false;

  const ok = (fall, extra = {}) => ({
    erlaubt: true,
    status: 200,
    code: null,
    grund: null,
    fall,
    statusName: null,
    schreibGesperrt: false,
    leseUndExportNur: false,
    vertragsendeAm: null,
    exportEnde: null,
    genehmigteTage: 0,
    ...extra,
  });
  const nein = (status, code, grund, fall, extra = {}) => ({
    erlaubt: false,
    status,
    code,
    grund,
    fall,
    statusName: null,
    schreibGesperrt: true,
    leseUndExportNur: false,
    vertragsendeAm: null,
    exportEnde: null,
    genehmigteTage: 0,
    ...extra,
  });

  if (zweck === "abmelden" || zweck === "betreiber" || zweck === "sicherung_auto"
    || rolle === "betreiber" || demo) {
    return ok(zweck === "abmelden" ? "abmelden" : (rolle === "betreiber" || zweck === "betreiber" ? "betreiber" : (demo ? "demo" : "sicherung_auto")));
  }
  const hatPersistiertenVertrag = objekt(a.vertragLesung) && a.vertragLesung.ok === true
    && a.vertragLesung.vertrag !== null && a.vertragLesung.vertrag !== undefined;
  if (!schalterAn && !hatPersistiertenVertrag) return ok("schalter_aus");

  const raum = typeof a.raum === "string" ? a.raum : "";
  const mandantId = typeof a.mandantId === "string" ? a.mandantId : "";
  if (!kennungGueltig(raum) || !kennungGueltig(mandantId)) {
    return nein(503, "VERTRAG_UNLESBAR", "Zielbetrieb für die Vertragsprüfung ist nicht eindeutig.", "anker_unlesbar");
  }

  const lesung = a.vertragLesung;
  if (!objekt(lesung) || lesung.ok !== true) {
    return nein(503, "VERTRAG_UNLESBAR", "Der Vertragsstatus oder sein Anker ist nicht lesbar. Es wurden keine weiteren Daten ausgeliefert.", "anker_unlesbar");
  }

  const v = lesung.vertrag;
  if (v === null || v === undefined) {
    return ok("altvertrag_fehlt");
  }

  if (!vertragPruefen(v).ok || v.raum !== raum || v.mandantId !== mandantId) {
    return nein(503, "VERTRAG_UNLESBAR", "Der Vertragsdatensatz ist nicht unversehrt oder passt nicht zu diesem Betrieb.", "anker_unlesbar");
  }

  const statusName = v.status;
  if (!tagGueltig(a.heute)) {
    return nein(503, "VERTRAG_UNLESBAR", "Der maßgebliche Kalendertag (Europe/Berlin) ist nicht prüfbar.", "anker_unlesbar", { statusName });
  }
  const heute = a.heute;

  if (statusName === "abgeschlossen") {
    return nein(403, "VERTRAG_ABGESCHLOSSEN", "Der Vertrag ist abgeschlossen. Es besteht kein Kundenzugriff mehr.", "abgeschlossen", { statusName });
  }

  if (!VERTRAG_EXPORT_AKTIV_STATUS.includes(statusName)) {
    if (zweck === "auskunft_selbst" || zweck === "loeschung_recht") {
      return ok(zweck, { statusName, schreibGesperrt: false });
    }
    const hatRuecknahme = statusName === "aktiv" && Array.isArray(v.historie)
      && v.historie.some((e) => e && e.von === "gekuendigt" && e.nach === "aktiv");
    return ok(hatRuecknahme ? "kuendigung_zurueckgenommen" : "laufend", { statusName });
  }

  const vertragsendeAm = typeof v.vertragsendeAm === "string" && tagGueltig(v.vertragsendeAm) ? v.vertragsendeAm : null;
  if (!vertragsendeAm) {
    if (statusName === "gekuendigt" || statusName === "vertragsende") {
      return nein(503, "VERTRAG_UNLESBAR", "Das Vertragsende ist nicht eindeutig prüfbar.", "anker_unlesbar", { statusName });
    }
    return nein(403, "VERTRAGSENDE_EXPORT_BEENDET", "Dieser Vertrag befindet sich ohne gültiges Exportfenster in der Abwicklung.", "abwicklung_ohne_ende", { statusName });
  }

  const genehmigteTage = genehmigteExportVerlaengerungTage(v);
  const endeMs = Date.parse(`${vertragsendeAm}T00:00:00Z`);
  const exportEndeDate = new Date(endeMs + (EXPORT_BIS_TAG + genehmigteTage) * 86400000);
  if (exportEndeDate.getUTCFullYear() > 9999) {
    return nein(503, "VERTRAG_UNLESBAR", "Die Exportfrist ist nicht prüfbar.", "anker_unlesbar", { statusName, vertragsendeAm });
  }
  const exportEnde = exportEndeDate.toISOString().slice(0, 10);

  if (heute > exportEnde) {
    return nein(
      403,
      "VERTRAGSENDE_EXPORT_BEENDET",
      "Der Vertrag und die Exportfrist sind beendet. Es werden keine weiteren Kundendaten ausgeliefert.",
      "export_beendet",
      { statusName, vertragsendeAm, exportEnde, genehmigteTage },
    );
  }

  if (zweck === "auskunft_selbst" || zweck === "loeschung_recht") {
    return ok(zweck, { statusName, schreibGesperrt: false, vertragsendeAm, exportEnde, genehmigteTage });
  }

  if (heute <= vertragsendeAm) {
    return ok("gekuendigt_aktiv", { statusName, vertragsendeAm, exportEnde, genehmigteTage });
  }

  if (zweck === "schreiben") {
    return nein(
      403,
      "VERTRAGSENDE_NUR_LESEN",
      "Der Vertrag ist beendet. Eine Exportfrist berechtigt nicht zur Bearbeitung.",
      "export_fenster",
      { statusName, leseUndExportNur: true, vertragsendeAm, exportEnde, genehmigteTage },
    );
  }
  if (zweck === "feed" || quelle === "feed") {
    return nein(
      403,
      "VERTRAGSENDE_NUR_LESEN",
      "Der Vertrag ist beendet. Automatisierte Kalender-Feeds werden nach dem Vertragsende nicht mehr ausgeliefert.",
      "export_fenster",
      { statusName, leseUndExportNur: true, vertragsendeAm, exportEnde, genehmigteTage },
    );
  }
  if (sonderZugang) {
    return nein(
      403,
      "VERTRAGSENDE_NUR_LESEN",
      "Nach dem Vertragsende sind Sonderzugänge im Exportfenster gesperrt.",
      "export_fenster",
      { statusName, leseUndExportNur: true, vertragsendeAm, exportEnde, genehmigteTage },
    );
  }

  const explizitExport = typeof a.exportBerechtigt === "boolean" ? a.exportBerechtigt : null;
  let darfImFenster = false;
  if (nurSicherung && quelle === "sicherungsschluessel" && zweck === "export") {
    darfImFenster = explizitExport !== false;
  } else if (quelle === "sitzung") {
    if (zweck === "lesen") darfImFenster = EXPORT_FENSTER_LESEN_ROLLEN.includes(rolle);
    else if (zweck === "bericht") darfImFenster = EXPORT_FENSTER_BERICHT_ROLLEN.includes(rolle);
    else if (zweck === "export") darfImFenster = explizitExport !== false && EXPORT_FENSTER_EXPORT_ROLLEN.includes(rolle);
  }
  if (!darfImFenster) {
    return nein(
      403,
      "VERTRAGSENDE_NUR_LESEN",
      "Nach dem Vertragsende sind nur individuell berechtigte Lese- und Exportzugriffe im Exportfenster zulässig.",
      "export_fenster",
      { statusName, leseUndExportNur: true, vertragsendeAm, exportEnde, genehmigteTage },
    );
  }

  return ok("export_fenster", {
    statusName,
    schreibGesperrt: true,
    leseUndExportNur: true,
    vertragsendeAm,
    exportEnde,
    genehmigteTage,
  });
}

/** Was folgt aus dem Stand? Nie eine Löschung. */
export function folge(v) {
  void v;
  return { loeschung: LOESCHUNG_DURCH_VERTRAGSENDE, hinweis: FRIST_S9_HINWEIS };
}
