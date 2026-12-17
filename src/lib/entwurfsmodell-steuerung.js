/* ==========================================================================
   ENTWURFSMODELL: BEDIENWEG FÜR DIE LEITUNG (WP-23 Option C, P18; A-4 Aktivierung je Betrieb, P18-11 Migration)

   Der Server (server/lib/entwurfsmodell-aktivierung.mjs, entwurfsmodell-migration.mjs) entscheidet alles: Rolle (Leitung mit org.edit und
   plan.publish), zweiter Faktor in der Sitzung, frische Anmeldung, Gültigkeit des Nachweises, Rückwegfristen. Dieses Modul baut nur die
   Rümpfe und deutet die Antworten; es schaltet nichts selbst, erfindet keine Rechtsgrundlage und trägt keinen Nachweis ein, den die
   Leitung nicht selbst ausgefüllt hat. Wer erfasst hat und wann, setzt der Server.

   Die Wege sind nur erreichbar, wenn der globale Schalter ENTWURFSMODELL_AN gilt; der Betrieb bleibt AUS, bis die Leitung den
   Mitbestimmungsnachweis erfasst und das Modell mit einer eigens genannten Rechtsgrundlage aktiviert hat.
   ========================================================================== */
import * as SP from "../speicher.js";
import { eigenesSpeichernAbschliessen, EIGENES_OFFEN } from "./entwurfsweg.js";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/* Spiegel der Serverlisten (entwurfsmodell-aktivierung.mjs); die Gleichheit prüft pruefungen/entwurfsmodell-steuerung-ui.test.js. */
export const VERTRETUNG_WAHL = Object.freeze([
  ["betriebsrat", "Betriebsrat"], ["personalrat", "Personalrat"], ["mav", "Mitarbeitervertretung (MAV)"], ["keine", "Keine Vertretung im Betrieb"]]);
export const VEREINBARUNG_WAHL = Object.freeze([
  ["betriebsvereinbarung", "Betriebsvereinbarung"], ["dienstvereinbarung", "Dienstvereinbarung"],
  ["regelungsabrede", "Regelungsabrede"], ["sonstige", "Sonstige Vereinbarung"]]);
export const VEREINBARUNGEN_MAX = 20;
export const RUECKWEG_TAGE = 14;
export const NACHWEIS_HINWEIS = "Dieser Nachweis dokumentiert, welche Arbeitnehmervertretung besteht und welche Vereinbarungen "
  + "die Dienstplanung regeln. Er ersetzt keine Rechtsgrundlage, keine Beteiligung der Vertretung und keine Vereinbarung.";

/** Die Wege, die diese Oberfläche ruft (Positivliste, wie in speicher.js). */
export const ENTWURFSMODELL_WEGE = Object.freeze(["mitbestimmungsnachweis", "entwurfsmodell-aktivierung", "entwurfsmodell-migration", "entwurfsmodell-migration-rueckweg"]);

/** Leeres Formular des Nachweises. */
export const leereVereinbarung = () => ({ art: "betriebsvereinbarung", bezeichnung: "", abgeschlossenAm: "", gegenstand: "", fundstelle: "" });
export const leeresNachweisFormular = () => ({ vertretung: "betriebsrat", vereinbarungen: [leereVereinbarung()], keineVertretungGrund: "", hinweisGelesen: false });

/** Formular aus dem gespeicherten Nachweis des Betriebs (zum Ergänzen); sonst leer. @param {any} nachweis */
export function nachweisFormularAus(nachweis) {
  if (!istObjekt(nachweis) || typeof nachweis.vertretung !== "string") return leeresNachweisFormular();
  return {
    vertretung: nachweis.vertretung,
    vereinbarungen: Array.isArray(nachweis.vereinbarungen) && nachweis.vereinbarungen.length
      ? nachweis.vereinbarungen.map((v) => ({ ...leereVereinbarung(), ...(istObjekt(v) ? v : {}) })) : (nachweis.vertretung === "keine" ? [] : [leereVereinbarung()]),
    keineVertretungGrund: typeof nachweis.keineVertretungGrund === "string" ? nachweis.keineVertretungGrund : "",
    hinweisGelesen: false,
  };
}

/** Rumpf für POST /api/mitbestimmungsnachweis genau in der Form, die der Server annimmt. @param {ReturnType<typeof leeresNachweisFormular>} f */
export function nachweisRumpf(f) {
  const keine = f.vertretung === "keine";
  return {
    vertretung: f.vertretung,
    vereinbarungen: keine ? [] : f.vereinbarungen.map((v) => ({ art: v.art, bezeichnung: v.bezeichnung.trim(), abgeschlossenAm: v.abgeschlossenAm,
      gegenstand: v.gegenstand.trim(), fundstelle: v.fundstelle.trim() })),
    ...(keine ? { keineVertretungGrund: f.keineVertretungGrund.trim() } : {}),
    hinweisGelesen: f.hinweisGelesen === true,
  };
}

/** Erste fehlende Angabe als Satz (Vorabprüfung für die Anzeige; der Server prüft alles noch einmal), sonst null. */
export function nachweisLuecke(f) {
  if (f.hinweisGelesen !== true) return "Bitte den Hinweis zum Nachweis lesen und bestätigen.";
  if (f.vertretung === "keine") return f.keineVertretungGrund.trim().length >= 10 ? null : "Ohne Vertretung: bitte eine Begründung angeben (mindestens 10 Zeichen).";
  if (!f.vereinbarungen.length) return "Mit Vertretung: bitte mindestens eine Vereinbarung angeben.";
  for (const v of f.vereinbarungen) {
    if (v.bezeichnung.trim().length < 3) return "Vereinbarung: bitte eine Bezeichnung angeben.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.abgeschlossenAm)) return "Vereinbarung: bitte das Datum des Abschlusses angeben.";
    if (v.gegenstand.trim().length < 3) return "Vereinbarung: bitte den Gegenstand angeben.";
    if (v.fundstelle.trim().length < 3) return "Vereinbarung: bitte die Fundstelle angeben.";
  }
  return null;
}

/** Stand der Einrichtung des Betriebs aus den Serverfeldern (nur lesend). @param {any} m */
export function entwurfsmodellLage(m) {
  const ein = istObjekt(m) && istObjekt(m.einstellungen) ? m.einstellungen : {};
  const n = istObjekt(ein.mitbestimmungsnachweis) && Number.isInteger(ein.mitbestimmungsnachweis.stand) ? ein.mitbestimmungsnachweis : null;
  const e = istObjekt(ein.entwurfsmodell) ? ein.entwurfsmodell : {};
  const mig = istObjekt(e.migration) ? e.migration : null;
  return {
    nachweis: n,
    aktiv: e.aktiv === true,
    aktiviertAm: typeof e.am === "string" ? e.am : null,
    rechtsgrundlage: typeof e.rechtsgrundlage === "string" ? e.rechtsgrundlage : null,
    nachweisStandAktiviert: Number.isInteger(e.nachweisStand) ? e.nachweisStand : null,
    migration: mig && !istObjekt(mig.zurueckgenommen) ? mig : null,
    migrationZurueck: !!(mig && istObjekt(mig.zurueckgenommen)),
  };
}

/** Texte zu den Fehlercodes des Servers; unbekannte Codes bekommen den allgemeinen Satz (nie ein Serverfreitext mit Daten). */
export const ABSAGE_TEXTE = Object.freeze({
  "keine-berechtigung": "Dafür fehlt die Berechtigung (nur die Leitung mit Recht zum Freigeben).",
  "zweiter-faktor-noetig": "Dieser Schritt braucht die Anmeldung mit dem zweiten Faktor. Bitte mit dem Code der Authenticator-App neu anmelden.",
  "entwurfsmodell-aus": "Das Entwurfsmodell ist auf diesem Server nicht freigegeben.",
  "betrieb-unbekannt": "Der Betrieb wurde nicht gefunden.",
  "nachweis-ungueltig": "Der Nachweis ist nicht vollständig oder nicht gültig.",
  "anfrage-ungueltig": "Die Angaben sind nicht gültig.",
  "nachweis-fehlt": "Zuerst den Mitbestimmungsnachweis erfassen.",
  "nachweis-geaendert": "Der Nachweis hat sich inzwischen geändert. Bitte den aktuellen Stand prüfen und erneut versuchen.",
  "schon-aktiv": "Das Entwurfsmodell ist in diesem Betrieb schon eingeschaltet.",
  "nicht-aktiv": "Das Entwurfsmodell ist in diesem Betrieb nicht eingeschaltet.",
  "rueckweg-zu": "Der Rückweg ist nicht mehr offen (Frist von 14 Tagen vorbei oder es gibt schon eine spätere Version).",
  "aenderung-entgegen": "Der Rückweg ist nicht möglich, weil seit der Migration Entwürfe oder Freigaben geändert wurden.",
  "schon-migriert": "Der Betrieb ist schon migriert.",
  "hinweis-unbestaetigt": "Der Hinweis zu Monaten jenseits des Prüffensters muss bestätigt werden.",
  "trockenlauf-geaendert": "Der Plan hat sich seit der Prüfung geändert. Bitte die Prüfung wiederholen.",
  "nicht-migriert": "Es gibt keine Migration, die zurückgenommen werden könnte.",
  "konflikt": "Der Betrieb wurde gleichzeitig geändert. Bitte neu laden und noch einmal versuchen.",
  "bestand-grenze": "Die Änderung passt nicht in die Grenzen des Betriebsstands.",
  "schreiben-unklar": "Ob gespeichert wurde, ist unklar. Der Stand wird neu geladen — bitte prüfen, bevor du es erneut versuchst.",
});
const ALLGEMEIN = "Das hat nicht geklappt. Bitte noch einmal versuchen.";
const ABGEMELDET = "Abgemeldet — bitte neu anmelden. Es wurde nichts geschrieben.";
const UNKLAR = "Ausgang unklar: Möglicherweise wurde gespeichert. Der Stand ist neu geladen — bitte prüfen, bevor du es erneut versuchst.";

/** Satz zu einer Absage des Servers. @param {any} d */
export function absageText(d) {
  if (!istObjekt(d)) return ALLGEMEIN;
  if (d.neuAnmelden === true) return "Für diesen Schritt muss die Anmeldung jünger als zwanzig Minuten sein. Bitte neu anmelden.";
  if (d.code === "nachweis-ungueltig" && typeof d.text === "string" && d.text.length <= 200) return `Der Nachweis ist nicht gültig: ${d.text}`;
  const t = typeof d.code === "string" && Object.hasOwn(ABSAGE_TEXTE, d.code) ? ABSAGE_TEXTE[d.code] : null;
  return t || ALLGEMEIN;
}

/**
 * Ruft einen Weg und deutet die Antwort. Rückgabe { ok, daten, text }: `ok` nur bei 200 mit ok === true. Status ab 500 oder leere
 * Antwort heißt „Ausgang unklar“ (neu laden). Zuerst wird die eigene Speicherwarteschlange abgeschlossen (wie beim Entwurf).
 * @param {any} k Kontext (melde, serverstandNachladen) @param {string} weg @param {any} rumpf
 */
export async function entwurfsmodellRufen(k, weg, rumpf) {
  if (!ENTWURFSMODELL_WEGE.includes(weg)) return { ok: false, daten: {}, text: ALLGEMEIN };
  if (!(await eigenesSpeichernAbschliessen())) return { ok: false, daten: {}, text: EIGENES_OFFEN };
  let r;
  try { r = await SP.entwurfsmodellWegSenden(weg, rumpf); }
  catch (e) {
    if (e && e.message === "nicht-angemeldet") return { ok: false, daten: {}, text: ABGEMELDET };
    await k.serverstandNachladen((s) => s);
    return { ok: false, daten: {}, text: UNKLAR };
  }
  const d = r && istObjekt(r.daten) ? r.daten : {};
  if (!r || !Number.isInteger(r.status) || r.status >= 500 || !Object.keys(d).length) {
    await k.serverstandNachladen((s) => s);
    return { ok: false, daten: {}, text: UNKLAR };
  }
  if (r.status === 200 && d.ok === true) return { ok: true, daten: d, text: "" };
  if (d.code === "nachweis-geaendert" || d.code === "konflikt" || d.code === "trockenlauf-geaendert") await k.serverstandNachladen((s) => s);
  return { ok: false, daten: d, text: absageText(d) };
}

/** Nachweis speichern. @param {any} k @param {ReturnType<typeof leeresNachweisFormular>} f */
export async function nachweisSpeichern(k, f) {
  const luecke = nachweisLuecke(f);
  if (luecke) return { ok: false, daten: {}, text: luecke };
  const e = await entwurfsmodellRufen(k, "mitbestimmungsnachweis", nachweisRumpf(f));
  if (e.ok) { await k.serverstandNachladen((s) => s); return { ...e, text: `Nachweis gespeichert (Stand ${e.daten.stand}).` }; }
  return e;
}

/** Entwurfsmodell im Betrieb einschalten, gebunden an den gesehenen Stand des Nachweises. @param {any} k @param {number} nachweisStand @param {string} rechtsgrundlage */
export async function modellEinschalten(k, nachweisStand, rechtsgrundlage) {
  const t = typeof rechtsgrundlage === "string" ? rechtsgrundlage.trim() : "";
  if (!Number.isInteger(nachweisStand)) return { ok: false, daten: {}, text: ABSAGE_TEXTE["nachweis-fehlt"] };
  if (t.length < 10) return { ok: false, daten: {}, text: "Bitte die Rechtsgrundlage nennen (mindestens 10 Zeichen)." };
  const e = await entwurfsmodellRufen(k, "entwurfsmodell-aktivierung", { aktion: "aktivieren", nachweisStand, rechtsgrundlage: t });
  if (e.ok) { await k.serverstandNachladen((s) => s); return { ...e, text: "Das Entwurfsmodell ist für diesen Betrieb eingeschaltet." }; }
  return e;
}

/** Entwurfsmodell im Betrieb zurücknehmen (Frist und Voraussetzungen prüft der Server). @param {any} k */
export async function modellZuruecknehmen(k) {
  const e = await entwurfsmodellRufen(k, "entwurfsmodell-aktivierung", { aktion: "zuruecknehmen" });
  if (e.ok) { await k.serverstandNachladen((s) => s); return { ...e, text: "Das Entwurfsmodell ist für diesen Betrieb zurückgenommen. Verlauf, Versionen und Entwürfe bleiben." }; }
  return e;
}

/** Trockenlauf der Migration (nur lesend). @param {any} k @param {string} [bis] */
export async function migrationPruefen(k, bis) {
  return entwurfsmodellRufen(k, "entwurfsmodell-migration", bis ? { bis } : {});
}

/** Migration ausführen, genau mit dem, was der Trockenlauf gezeigt hat (Monate, Hinweis). @param {any} k @param {any} plan Antwort des Trockenlaufs */
export async function migrationAusfuehren(k, plan) {
  if (!istObjekt(plan) || !Array.isArray(plan.monate)) return { ok: false, daten: {}, text: ALLGEMEIN };
  const rumpf = { bestaetigt: true, monate: plan.monate.map((z) => z.ym),
    ...(istObjekt(plan.hinweis) && Array.isArray(plan.hinweis.monate) ? { jenseits: plan.hinweis.monate } : {}) };
  const e = await entwurfsmodellRufen(k, "entwurfsmodell-migration", rumpf);
  if (e.ok) { await k.serverstandNachladen((s) => s); return { ...e, text: "Die Migration ist ausgeführt. Der Rückweg ist 14 Tage offen, solange keine spätere Version entsteht." }; }
  return e;
}

/** Migration zurücknehmen. @param {any} k */
export async function migrationZuruecknehmen(k) {
  const e = await entwurfsmodellRufen(k, "entwurfsmodell-migration-rueckweg", { bestaetigt: true });
  if (e.ok) { await k.serverstandNachladen((s) => s); return { ...e, text: "Die Migration ist zurückgenommen." }; }
  return e;
}

/** Monat JJJJ-MM als „MM/JJJJ“ für die Anzeige. @param {string} ym */
export const monatText = (ym) => (typeof ym === "string" && /^\d{4}-\d{2}$/.test(ym) ? `${ym.slice(5)}/${ym.slice(0, 4)}` : "");
