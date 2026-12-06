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

export const VERTRAG_FORMAT = 1;
export const VERTRAG_STATUS = Object.freeze(["testbetrieb", "aktiv", "gekuendigt", "vertragsende", "abwicklung", "pruefung", "abgeschlossen"]);
export const LOESCHUNG_DURCH_VERTRAGSENDE = false;
export const VERTRAG_FELDER_OHNE_PERSONEN = true;
export const FRIST_S9_HINWEIS = "Das Vertragsende löst keine Löschung aus. Welche Frist danach gilt (S-9), ist eine rechtliche Prüfung und keine Festlegung dieses Modells.";

const UEBERGAENGE = Object.freeze({
  testbetrieb: ["aktiv", "abwicklung"], aktiv: ["gekuendigt"], gekuendigt: ["vertragsende", "aktiv"], vertragsende: ["abwicklung"],
  abwicklung: ["pruefung"], pruefung: ["abgeschlossen"], abgeschlossen: [],
});
const NULL_HASH = "0".repeat(64);
const KENNUNG = /^[A-Za-z0-9._-]{1,120}$/;
const DURCH = /^[A-Za-z0-9._:-]{1,80}$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const tagGueltig = (t) => typeof t === "string" && TAG.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
/** Plausibilität (W215 Review G3): nicht vor 2000; Vertragsbeginn höchstens ein Jahr, Vertragsende (längere Laufzeiten) höchstens zwei Jahre nach heute. */
const GRENZE_FRUEH = "2000-01-01";
const plausibel = (/** @type {string} */ tag, /** @type {string} */ heute, jahre = 1) => {
  const d = new Date(`${heute}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() + jahre);
  return tag >= GRENZE_FRUEH && tag <= d.toISOString().slice(0, 10);
};
const kennungGueltig = (k) => typeof k === "string" && KENNUNG.test(k) && !/^\.+$/.test(k);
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

/* Aus der Historie abgeleitete Felder (einzige Quelle der Datumsfelder). */
function ableiten(historie) {
  const z = { status: null, vertragsbeginn: null, kuendigungAm: null, vertragsendeAm: null, exportAm: null, pruefungAm: null, abgeschlossenAm: null, kaufmaennischeRef: null };
  for (const e of historie) {
    z.status = e.nach;
    if (e.nach === "testbetrieb") z.kaufmaennischeRef = e.ref;
    if (e.nach === "aktiv") { if (e.beginn) z.vertragsbeginn = e.beginn; if (e.von === "gekuendigt") { z.kuendigungAm = null; z.vertragsendeAm = null; } }
    if (e.nach === "gekuendigt") { z.kuendigungAm = e.am; z.vertragsendeAm = e.ende; }
    if (e.nach === "pruefung") z.exportAm = e.am;
    if (e.nach === "abgeschlossen") { z.pruefungAm = e.am; z.abgeschlossenAm = e.am; }
  }
  return z;
}
const mitFeldern = (raum, mandantId, historie) => ({ format: VERTRAG_FORMAT, raum, mandantId, ...ableiten(historie), historie });

/**
 * Neuer Vertragsdatensatz im Status „testbetrieb“.
 * @param {{raum: string, mandantId: string, heute: string, durch: string, kaufmaennischeRef?: string|null}} a
 */
export function vertragAnlegen(a) {
  if (!a || !kennungGueltig(a.raum) || !kennungGueltig(a.mandantId)) return absage("BETRIEB", "Raum und Betrieb: nur Kennungen.", 400);
  if (typeof a.durch !== "string" || !DURCH.test(a.durch)) return absage("DURCH", "Die Kennung des Betreibers fehlt.", 400);
  if (!tagGueltig(a.heute)) return absage("DATUM", "Kein gültiges Datum.", 400);
  const ref = a.kaufmaennischeRef === undefined || a.kaufmaennischeRef === null ? null : a.kaufmaennischeRef;
  if (ref !== null && !(typeof ref === "string" && DURCH.test(ref))) return absage("ANGABEN", "kaufmaennischeRef: nur eine neutrale Kennung.", 400);
  const e0 = { nr: 1, von: null, nach: "testbetrieb", am: a.heute, durch: a.durch, vermerk: null, beginn: null, ende: null, ref, vorher: NULL_HASH };
  const historie = [{ ...e0, hash: hashEintrag(e0) }];
  return { ok: true, vertrag: mitFeldern(a.raum, a.mandantId, historie) };
}

/**
 * Statuswechsel. Prüft Übergang, Datum (nicht in der Zukunft, nicht vor dem letzten Eintrag), Pflichtangaben je Übergang.
 * @param {any} v @param {{nach: any, am: string, heute: string, durch: string, vertragsbeginn?: string, vertragsendeAm?: string, vermerk?: string}} a
 */
export function statusWechseln(v, a) {
  if (!vertragPruefen(v).ok) return absage("VERTRAG_UNGUELTIG", "Der Vertragsdatensatz ist nicht unversehrt.", 503);
  if (!a || typeof a.nach !== "string" || !VERTRAG_STATUS.includes(a.nach)) return absage("STATUS", "Unbekannter Status.", 400);
  if (!UEBERGAENGE[v.status].includes(a.nach)) return absage("UEBERGANG", `Von „${v.status}“ nicht nach „${a.nach}“.`, 409);
  if (typeof a.durch !== "string" || !DURCH.test(a.durch)) return absage("DURCH", "Die Kennung des Betreibers fehlt.", 400);
  const letzte = v.historie[v.historie.length - 1];
  if (!tagGueltig(a.am) || !tagGueltig(a.heute) || a.am > a.heute || a.am < letzte.am) return absage("DATUM", "Datum: gültig, nicht in der Zukunft, nicht vor dem letzten Eintrag.");
  if (a.vermerk !== undefined && a.vermerk !== null && !vermerkGueltig(a.vermerk)) return absage("VERMERK", "Vermerk: 5 bis 200 Zeichen, keine Adressen oder Personenangaben.");
  if (a.nach === "abgeschlossen" && !vermerkGueltig(a.vermerk)) return absage("VERMERK", "Der Abschluss verlangt den Vermerk der Aufbewahrungs- und Löschprüfung.");
  let beginn = null, ende = null;
  if (a.nach === "aktiv" && v.status === "testbetrieb") {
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
  if (a.nach === "vertragsende" && a.am < v.vertragsendeAm) return absage("VERTRAGSENDE_NICHT_ERREICHT", "Das Vertragsende ist noch nicht erreicht; der Übergang darf nicht davor datiert sein.");
  const e0 = { nr: v.historie.length + 1, von: v.status, nach: a.nach, am: a.am, durch: a.durch, vermerk: a.vermerk ? a.vermerk.trim() : null, beginn, ende, ref: null, vorher: letzte.hash };
  const historie = [...v.historie, { ...e0, hash: hashEintrag(e0) }];
  return { ok: true, vertrag: mitFeldern(v.raum, v.mandantId, historie) };
}

const SCHLUESSEL = ["format", "raum", "mandantId", "status", "vertragsbeginn", "kuendigungAm", "vertragsendeAm", "exportAm", "pruefungAm", "abgeschlossenAm", "kaufmaennischeRef", "historie"];
const EINTRAG = ["nr", "von", "nach", "am", "durch", "vermerk", "beginn", "ende", "ref", "vorher", "hash"];
const gleich = (o, soll) => Object.keys(o).sort().join() === [...soll].sort().join();

/** Ist der Datensatz unversehrt (Format, Kette, Übergänge, abgeleitete Felder)? @returns {{ok: true} | {ok: false, grund: string}} */
export function vertragPruefen(v) {
  const f = (/** @type {string} */ grund) => ({ ok: false, grund });
  if (!objekt(v) || !gleich(v, SCHLUESSEL) || v.format !== VERTRAG_FORMAT || !kennungGueltig(v.raum) || !kennungGueltig(v.mandantId)) return f("Aufbau");
  if (!Array.isArray(v.historie) || !v.historie.length) return f("Historie");
  let vorher = NULL_HASH, von = null, vorTag = "";
  for (const [i, e] of v.historie.entries()) {
    if (!objekt(e) || !gleich(e, EINTRAG) || e.nr !== i + 1 || e.von !== von || !VERTRAG_STATUS.includes(e.nach) || e.vorher !== vorher || e.hash !== hashEintrag(e)) return f(`Eintrag ${i + 1}`);
    if (i === 0 ? e.nach !== "testbetrieb" : !UEBERGAENGE[von].includes(e.nach)) return f(`Übergang ${i + 1}`);
    if (!tagGueltig(e.am) || e.am < vorTag || !DURCH.test(String(e.durch)) || !(e.vermerk === null || vermerkGueltig(e.vermerk))) return f(`Angaben ${i + 1}`);
    if (!(e.beginn === null || tagGueltig(e.beginn)) || !(e.ende === null || tagGueltig(e.ende)) || !(e.ref === null || DURCH.test(String(e.ref)))) return f(`Daten ${i + 1}`);
    vorher = e.hash; von = e.nach; vorTag = e.am;
  }
  const soll = ableiten(v.historie);
  for (const k of Object.keys(soll)) if (kanonisch(v[k]) !== kanonisch(soll[k])) return f(`Feld ${k}`);
  return { ok: true };
}

/** Was folgt aus dem Stand? Nie eine Löschung. */
export function folge(v) {
  void v;
  return { loeschung: LOESCHUNG_DURCH_VERTRAGSENDE, hinweis: FRIST_S9_HINWEIS };
}
