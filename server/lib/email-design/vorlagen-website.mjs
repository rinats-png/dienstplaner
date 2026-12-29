/* ==========================================================================
   E-MAIL-DESIGN — Website-Vorlagen

   Vorlagen (7 Stück):
     - kontakt_intern                   (internes Postfach; Löschhinweis nur in interneLoeschNotiz)
     - kontakt_eingang_kontakt          (extern, Sie, ohne Echo, ohne Bearbeitungsfrist)
     - kontakt_eingang_support          (extern, Sie, ohne Echo, ohne Bearbeitungsfrist)
     - kontakt_eingang_vorfuehrung      (extern, Sie, ohne Echo, ohne Bearbeitungsfrist)
     - kontakt_eingang_testzugang       (extern, Sie, ohne Echo, ohne Bearbeitungsfrist)
     - kontakt_eingang_angebot          (extern, Sie, ohne Echo, ohne Bearbeitungsfrist)
     - kontakt_eingang_datenschutz_avv  (extern, Sie, ohne Echo, ohne Bearbeitungsfrist)

   Vertrag (Basismodule):
     - konfig.mjs: emailKonfig(env)
     - layout.mjs: anredeZeile, baueEmailLayout, sichereUrl, sicherRendern
     - infoFelder: Array<{ label: string, wert: string }>
     - aktion:     { label: string, url: string } | undefined

   Sicherheit:
     - Kein interner Dokumentationspfad (kein docs/legal/..., kein .md-Verweis).
     - Externe Eingangsbestätigungen spiegeln keinerlei frei eingegebene Felder
       (kein Name, Unternehmen, Nachricht, Terminwunsch, Telefon, Adresse) und
       nennen keine erfundenen Bearbeitungsfristen oder Rechts-/Registerangaben.
     - Alle Kopfzeilenwerte (Betreff, replyTo) werden gegen CR/LF, Steuer- und
       Bidi-Zeichen gehärtet.
   ========================================================================== */

import { emailKonfig } from "./konfig.mjs";
import { anredeZeile, baueEmailLayout, sichereUrl, sicherRendern } from "./layout.mjs";

const STEUER_GLOB = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g; // eslint-disable-line no-control-regex
const STEUER_AUSSER_ZEILE_GLOB = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g; // eslint-disable-line no-control-regex

const BETREFF_MAX = 240;
const GRENZE_NAME = 100;
const GRENZE_UNTERNEHMEN = 120;
const GRENZE_MAIL = 200;
const GRENZE_TEL = 40;
const GRENZE_BRANCHE = 80;
const GRENZE_TERMIN = 200;
const GRENZE_NACHRICHT = 4000;

const EINFACHE_MAIL_RE = /^[^\s<>",;:'\\]+@[^\s<>",;:'\\]+\.[^\s<>",;:'\\]+$/;

const kuerzen = (s, max) => {
  if (!max || s.length <= max) return s;
  return Array.from(s).slice(0, max).join("");
};

function einzeiligSicher(wert, max = 0) {
  const bereinigt = String(wert ?? "").replace(STEUER_GLOB, " ").replace(/\s+/g, " ").trim();
  return kuerzen(bereinigt, max);
}

function mehrzeiligSicher(wert, max = GRENZE_NACHRICHT) {
  const bereinigt = String(wert ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(STEUER_AUSSER_ZEILE_GLOB, "")
    .trim();
  return kuerzen(bereinigt, max);
}

function sichereReplyTo(wert) {
  const mail = einzeiligSicher(wert, GRENZE_MAIL);
  if (!mail || mail.length > 254 || !EINFACHE_MAIL_RE.test(mail)) return null;
  const teile = mail.split("@");
  if (teile.length !== 2) return null;
  const [, domain] = teile;
  if (!domain || domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) return null;
  return mail;
}

function sichereAktion(label, rohUrl) {
  if (!rohUrl) return undefined;
  const url = sichereUrl(String(rohUrl));
  if (typeof url !== "string" || !url || /[\r\n\0]/.test(url)) return undefined;
  return { label: einzeiligSicher(label, 80), url };
}

function konfigAus(opt) {
  if (opt && typeof opt === "object" && opt.konfig && typeof opt.konfig === "object") return opt.konfig;
  if (opt && typeof opt === "object" && (
    opt.marke || opt.produktName || opt.kontaktMail || opt.websiteUrl || opt.appUrl
    || opt.datenschutzUrl || opt.impressumUrl || opt.kontaktUrl
    || Object.hasOwn(opt, "betreiberAngabe") || Object.hasOwn(opt, "pflichtAngaben")
  )) {
    return opt;
  }
  return emailKonfig();
}

function markenName(konfig) {
  return einzeiligSicher((konfig && (konfig.marke || konfig.produktName)) || "CENTRIC", 80) || "CENTRIC";
}

function standardGruss(konfig) {
  return `Mit freundlichen Grüßen\nIhr ${markenName(konfig)}-Team`;
}

function baueFallbackText({ anrede, ueberschrift, absaetze = [], infoFelder = [], aktion, hinweis, interneLoeschNotiz, gruss }) {
  const teile = [];
  if (ueberschrift) teile.push(ueberschrift, "");
  if (anrede) teile.push(anrede, "");
  for (const a of absaetze) {
    if (a) teile.push(a, "");
  }
  if (infoFelder.length) {
    for (const f of infoFelder) teile.push(`${f.label}: ${f.wert}`);
    teile.push("");
  }
  if (aktion && aktion.url) teile.push(`${aktion.label}: ${aktion.url}`, "");
  if (hinweis) teile.push(hinweis, "");
  if (interneLoeschNotiz) teile.push(interneLoeschNotiz, "");
  if (gruss) teile.push(gruss);
  return teile.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function renderSicher(parameter, fallbackText) {
  const ergebnis = sicherRendern(() => baueEmailLayout(parameter), fallbackText);
  const html = ergebnis && typeof ergebnis === "object" && typeof ergebnis.html === "string"
    ? ergebnis.html
    : null;
  const text = ergebnis && typeof ergebnis === "object" && typeof ergebnis.text === "string" && ergebnis.text.trim()
    ? ergebnis.text
    : (typeof ergebnis === "string" && ergebnis.trim() ? ergebnis : fallbackText);
  const inlineBilder = ergebnis && typeof ergebnis === "object" && Array.isArray(ergebnis.inlineBilder)
    ? ergebnis.inlineBilder
    : [];
  return { html, text, inlineBilder };
}

/** Anzeigenamen für Anliegen-Schlüssel (nur bekannte Schlüssel; niemals ungefilterte Eingabe). */
export const WEBSITE_ANLIEGEN_LABELS = Object.freeze({
  kontakt: "Kontaktanfrage",
  support: "Support",
  vorfuehrung: "Produktvorführung",
  testzugang: "Testzugang anfordern",
  angebot: "Angebot anfordern",
  av: "AV-Unterlagen anfordern",
  datenschutz_avv: "Datenschutz / AV-Unterlagen",
});

const EINGANG_ZUORDNUNG = Object.freeze({
  kontakt: "kontakt_eingang_kontakt",
  support: "kontakt_eingang_support",
  vorfuehrung: "kontakt_eingang_vorfuehrung",
  testzugang: "kontakt_eingang_testzugang",
  angebot: "kontakt_eingang_angebot",
  av: "kontakt_eingang_datenschutz_avv",
  datenschutz_avv: "kontakt_eingang_datenschutz_avv",
});

/** Bildet einen Anliegen-Schlüssel fail-closed auf die externe Bestätigungsvorlage ab (oder null). */
export function kontaktEingangVorlageId(anliegen) {
  if (typeof anliegen !== "string" || !Object.hasOwn(EINGANG_ZUORDNUNG, anliegen)) return null;
  return EINGANG_ZUORDNUNG[anliegen];
}

const EINGANG_DEFINITIONEN = Object.freeze({
  kontakt_eingang_kontakt: Object.freeze({
    label: "Kontaktanfrage",
    betreffThema: "Ihre Kontaktanfrage",
    ueberschrift: "Ihre Kontaktanfrage ist eingegangen",
    intro: "Vielen Dank für Ihre Nachricht über das Kontaktformular.",
    folge: "Wir haben Ihr Anliegen erhalten und melden uns über die von Ihnen angegebene E-Mail-Adresse bei Ihnen.",
  }),
  kontakt_eingang_support: Object.freeze({
    label: "Support",
    betreffThema: "Ihre Support-Anfrage",
    ueberschrift: "Ihre Support-Anfrage ist eingegangen",
    intro: "Vielen Dank für Ihre Support-Anfrage über das Kontaktformular.",
    folge: "Wir haben Ihr Anliegen erhalten und melden uns über die von Ihnen angegebene E-Mail-Adresse bei Ihnen.",
  }),
  kontakt_eingang_vorfuehrung: Object.freeze({
    label: "Produktvorführung",
    betreffThema: "Ihre Anfrage zur Produktvorführung",
    ueberschrift: "Ihre Anfrage zur Produktvorführung ist eingegangen",
    intro: "Vielen Dank für Ihr Interesse an einer Produktvorführung.",
    folge: "Wir haben Ihre Anfrage erhalten und melden uns zur Abstimmung über die von Ihnen angegebene E-Mail-Adresse bei Ihnen.",
  }),
  kontakt_eingang_testzugang: Object.freeze({
    label: "Testzugang",
    betreffThema: "Ihre Anfrage zum Testzugang",
    ueberschrift: "Ihre Anfrage zum Testzugang ist eingegangen",
    intro: "Vielen Dank für Ihr Interesse an einem Testzugang.",
    folge: "Wir haben Ihre Anfrage erhalten und melden uns zu den nächsten Schritten über die von Ihnen angegebene E-Mail-Adresse bei Ihnen.",
  }),
  kontakt_eingang_angebot: Object.freeze({
    label: "Angebotsanfrage",
    betreffThema: "Ihre Angebotsanfrage",
    ueberschrift: "Ihre Angebotsanfrage ist eingegangen",
    intro: "Vielen Dank für Ihre Angebotsanfrage über das Kontaktformular.",
    folge: "Wir haben Ihre Anfrage erhalten und melden uns über die von Ihnen angegebene E-Mail-Adresse bei Ihnen.",
  }),
  kontakt_eingang_datenschutz_avv: Object.freeze({
    label: "Datenschutz / AV-Unterlagen",
    betreffThema: "Ihre Anfrage zu Datenschutz und AV-Unterlagen",
    ueberschrift: "Ihre Anfrage zu Datenschutz und AV-Unterlagen ist eingegangen",
    intro: "Vielen Dank für Ihre Anfrage zu Datenschutz- beziehungsweise AV-Unterlagen.",
    folge: "Wir haben Ihr Anliegen erhalten und melden uns über die von Ihnen angegebene E-Mail-Adresse bei Ihnen.",
  }),
});

/**
 * Interne E-Mail an das CENTRIC-Postfach (Kontaktformular der Website).
 * Enthält bewusst keinen Dokumentationspfad; der Löschhinweis steht ausschließlich in `interneLoeschNotiz`.
 *
 * @param {Record<string, unknown>} [daten]
 * @param {{ konfig?: Record<string, any> } | Record<string, any>} [opt]
 */
export function kontaktInternMail(daten = {}, opt = {}) {
  const d = daten && typeof daten === "object" ? daten : {};
  const konfig = konfigAus(opt);
  const art = typeof d.anliegen === "string" && Object.hasOwn(WEBSITE_ANLIEGEN_LABELS, d.anliegen)
    ? d.anliegen
    : "kontakt";
  const anliegenLabel = WEBSITE_ANLIEGEN_LABELS[art];
  const vorf = art === "vorfuehrung";

  const name = einzeiligSicher(d.name, GRENZE_NAME);
  const unternehmen = einzeiligSicher(d.unternehmen ?? d.betrieb, GRENZE_UNTERNEHMEN);
  const antwortMail = einzeiligSicher(d.mail, GRENZE_MAIL);
  const replyTo = sichereReplyTo(d.mail);
  const telefon = einzeiligSicher(d.tel ?? d.telefon, GRENZE_TEL);
  const branche = einzeiligSicher(d.branche, GRENZE_BRANCHE);
  const termin = einzeiligSicher(d.termin, GRENZE_TERMIN);
  const nachricht = mehrzeiligSicher(d.nachricht, GRENZE_NACHRICHT);

  let standorte = "";
  if (typeof d.standorte === "number" && Number.isInteger(d.standorte) && d.standorte >= 1 && d.standorte <= 9999) {
    standorte = String(d.standorte);
  } else if (typeof d.standorte === "string") {
    const roh = einzeiligSicher(d.standorte, 10);
    if (/^\d{1,4}$/.test(roh)) {
      const n = Number(roh);
      if (Number.isInteger(n) && n >= 1 && n <= 9999) standorte = String(n);
    }
  }

  const betreffRoh = vorf
    ? `Website: Produktvorführung für ${unternehmen || name || "Anfrage"}`
    : `Website: ${anliegenLabel} von ${name || "Anfrage"}`;
  const betreff = einzeiligSicher(betreffRoh, BETREFF_MAX);

  const infoFelder = [
    { label: "Anliegen", wert: anliegenLabel },
    { label: "Name", wert: name || "—" },
    { label: "Unternehmen", wert: unternehmen || "—" },
    { label: "Antwortadresse", wert: antwortMail || "—" },
    { label: "Telefon", wert: telefon || "—" },
    ...(branche ? [{ label: "Branche", wert: branche }] : []),
    ...(standorte ? [{ label: "Standorte", wert: standorte }] : []),
    ...(vorf || termin ? [{ label: "Terminwunsch", wert: termin || "—" }] : []),
  ];

  const nachrichtAbsaetze = nachricht
    ? nachricht.split(/\n{2,}/).map((teil) => teil.trim()).filter(Boolean)
    : ["—"];

  const anrede = anredeZeile({ stil: "sie" });
  const ueberschrift = einzeiligSicher(`${anliegenLabel} über die Website`, 140);
  const preheader = einzeiligSicher(`Neue ${anliegenLabel} über das Kontaktformular.`, 140);
  const absaetze = [
    "Über das Kontaktformular der Website ist eine neue Anfrage eingegangen.",
    ...nachrichtAbsaetze,
  ];
  const hinweis = "Gesendet über das Kontaktformular der Website. Die Datenschutzhinweise wurden bestätigt.";
  const interneLoeschNotiz = "CENTRIC speichert diese Anfrage nicht im Formularweg; sie liegt nur in diesem Postfach. "
    + "Bitte nach Abschluss des Vorgangs löschen, soweit keine Aufbewahrungspflicht besteht.";
  const gruss = standardGruss(konfig);

  const parameter = {
    vorlageId: "kontakt_intern",
    typ: "intern",
    preheader,
    anlass: "Interne Kontaktanfrage",
    anrede,
    ueberschrift,
    absaetze,
    infoFelder,
    hinweis,
    interneLoeschNotiz,
    gruss,
    konfig,
  };
  const fallbackText = baueFallbackText(parameter);
  const gerendert = renderSicher(parameter, fallbackText);
  return {
    vorlageId: "kontakt_intern",
    betreff,
    replyTo,
    ...gerendert,
  };
}

/**
 * Externe Eingangsbestätigung ohne jegliches Echo frei eingegebener Formularfelder
 * und ohne erfundene Bearbeitungsfristen.
 *
 * @param {keyof typeof EINGANG_DEFINITIONEN} vorlageId
 * @param {Record<string, unknown>} [_ignoriert]  bewusst nicht gespiegelt (Anti-Phishing / Anti-Echo)
 * @param {{ konfig?: Record<string, any> } | Record<string, any>} [opt]
 */
function baueEingangsBestaetigung(vorlageId, _ignoriert = {}, opt = {}) {
  if (!Object.hasOwn(EINGANG_DEFINITIONEN, vorlageId)) {
    throw new Error(`Unbekannte Website-Vorlage: ${String(vorlageId)}`);
  }
  const def = EINGANG_DEFINITIONEN[vorlageId];
  const konfig = konfigAus(opt);
  const marke = markenName(konfig);
  const betreff = einzeiligSicher(`Eingangsbestätigung: ${def.betreffThema} bei ${marke}`, BETREFF_MAX);
  const anrede = anredeZeile({ stil: "sie" });
  const absaetze = [def.intro, def.folge];
  const infoFelder = [{ label: "Anliegen", wert: def.label }];
  const aktion = sichereAktion("Zur Website", konfig && konfig.websiteUrl);
  const hinweis = "Aus Sicherheitsgründen enthält diese Eingangsbestätigung keine Inhalte aus Ihrem Formular. "
    + "Falls Sie diese Anfrage nicht selbst ausgelöst haben, können Sie diese E-Mail ignorieren.";
  const gruss = standardGruss(konfig);

  const parameter = {
    vorlageId,
    typ: "extern",
    preheader: `${def.betreffThema} ist bei uns eingegangen.`,
    anlass: "Eingangsbestätigung",
    anrede,
    ueberschrift: def.ueberschrift,
    absaetze,
    infoFelder,
    ...(aktion ? { aktion } : {}),
    hinweis,
    gruss,
    konfig,
  };
  const fallbackText = baueFallbackText(parameter);
  const gerendert = renderSicher(parameter, fallbackText);
  return {
    vorlageId,
    betreff,
    ...gerendert,
  };
}

export const kontaktEingangKontaktMail = (daten, opt) => baueEingangsBestaetigung("kontakt_eingang_kontakt", daten, opt);
export const kontaktEingangSupportMail = (daten, opt) => baueEingangsBestaetigung("kontakt_eingang_support", daten, opt);
export const kontaktEingangVorfuehrungMail = (daten, opt) => baueEingangsBestaetigung("kontakt_eingang_vorfuehrung", daten, opt);
export const kontaktEingangTestzugangMail = (daten, opt) => baueEingangsBestaetigung("kontakt_eingang_testzugang", daten, opt);
export const kontaktEingangAngebotMail = (daten, opt) => baueEingangsBestaetigung("kontakt_eingang_angebot", daten, opt);
export const kontaktEingangDatenschutzAvvMail = (daten, opt) => baueEingangsBestaetigung("kontakt_eingang_datenschutz_avv", daten, opt);

/** Registry aller 7 Website-E-Mail-Vorlagen. */
export const WEBSITE_VORLAGEN = Object.freeze({
  kontakt_intern: kontaktInternMail,
  kontakt_eingang_kontakt: kontaktEingangKontaktMail,
  kontakt_eingang_support: kontaktEingangSupportMail,
  kontakt_eingang_vorfuehrung: kontaktEingangVorfuehrungMail,
  kontakt_eingang_testzugang: kontaktEingangTestzugangMail,
  kontakt_eingang_angebot: kontaktEingangAngebotMail,
  kontakt_eingang_datenschutz_avv: kontaktEingangDatenschutzAvvMail,
});

/**
 * Baut eine Website-E-Mail anhand ihrer Vorlagen-ID (fail-closed bei unbekannter ID).
 * @param {string} vorlageId
 * @param {Record<string, unknown>} [daten]
 * @param {{ konfig?: Record<string, any> } | Record<string, any>} [opt]
 */
export function baueWebsiteMail(vorlageId, daten = {}, opt = {}) {
  if (typeof vorlageId !== "string" || !Object.hasOwn(WEBSITE_VORLAGEN, vorlageId)) {
    throw new Error(`Unbekannte Website-Vorlage: ${String(vorlageId)}`);
  }
  return WEBSITE_VORLAGEN[vorlageId](daten, opt);
}
