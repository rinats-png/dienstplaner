/* ==========================================================================
   E-MAIL-DESIGN — Konto-Vorlagen

   Vorlagen (9 Stück, durchgängig Sie-Ansprache, neutrale Anrede falls unklar):
     - registrierung            (extern, E-Mail-Bestätigung bei Selbstregistrierung; 24 h Default)
     - willkommen               (betrieb, Willkommen nach Aktivierung)
     - mail_bestaetigung        (mitarbeiter, Bestätigungscode ohne Name/Betrieb; 30 Min. Default)
     - einladung                (mitarbeiter, Einladung in einen Betrieb; 7 Tage Default)
     - zugang_einrichtung       (mitarbeiter, Erstpasswort / Zugang einrichten; 15 Min. Default)
     - kontowiederherstellung   (extern, Passwort zurücksetzen: "anfrage" 30 Min. | "geaendert" ohne Link)
     - sicherheit_2fa           (extern, 2FA "code" | "eingerichtet" | "gewechselt"; ohne Link/Code/Name)
     - sicherheit_verlust       (mitarbeiter, Verlustfall "eroeffnet" | "eingeloest" | "vertretungsfall"; ohne Link/Code)
     - sicherheit_einstellung   (extern, sicherheitsrelevante Einstellungsänderung; ohne Link/Code)

   Vertrag (Basismodule):
     - konfig.mjs: emailKonfig(env)
     - layout.mjs: anredeZeile, baueEmailLayout, sichereUrl, sicherRendern
     - infoFelder: Array<{ label: string, wert: string }>
     - aktion:     { label: string, url: string } | undefined

   Sicherheit:
     - Keine erfundenen Geschlechtsanreden, Gesellschaftsformen, Handelsregister-
       oder Steuernummern.
     - Alle Fristvorgaben entsprechen server/lib/token.mjs (FRISTEN),
       server/lib/mailbestaetigung.mjs (CODE_FRIST_MS) und
       server/lib/kontofaktor-benachrichtigung.mjs (72 Stunden).
     - Sicherheits- und Änderungsbenachrichtigungen enthalten bewusst keinen Link
       und keinen Einmalcode (auch dann nicht, wenn fälschlich einer übergeben wird).
     - Header-/Steuer-/Bidi-Zeichen werden vor Übergabe bereinigt; URLs laufen
       durch sichereUrl() (fail-closed bei unsicheren Schemata).
   ========================================================================== */

import { emailKonfig } from "./konfig.mjs";
import { anredeZeile, baueEmailLayout, sichereUrl, sicherRendern } from "./layout.mjs";

const STEUER_GLOB = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g; // eslint-disable-line no-control-regex

const BETREFF_MAX = 240;
const GRENZE_NAME = 100;
const GRENZE_ANREDE = 40;
const GRENZE_BETRIEB = 120;
const GRENZE_CODE = 32;
const GRENZE_FALL = 64;
const GRENZE_AENDERUNG = 120;
const GRENZE_ZEIT = 64;

const kuerzen = (s, max) => {
  if (!max || s.length <= max) return s;
  return Array.from(s).slice(0, max).join("");
};

function einzeiligSicher(wert, max = 0) {
  const bereinigt = String(wert ?? "").replace(STEUER_GLOB, " ").replace(/\s+/g, " ").trim();
  return kuerzen(bereinigt, max);
}

function positiveGanzzahl(wert, vorgabe) {
  if (wert === undefined || wert === null || wert === "") return vorgabe;
  if (typeof wert !== "number" && typeof wert !== "string") return null;
  const n = typeof wert === "number" ? wert : (/^\d{1,5}$/.test(wert.trim()) ? Number(wert.trim()) : NaN);
  return Number.isInteger(n) && n > 0 && n <= 10000 ? n : null;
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

function neutraleOderBekannteAnrede(daten = {}) {
  const name = einzeiligSicher(daten && daten.name, GRENZE_NAME);
  const anrede = einzeiligSicher(daten && daten.anrede, GRENZE_ANREDE);
  return anredeZeile({
    stil: "sie",
    ...(name ? { name } : {}),
    ...(anrede ? { anrede } : {}),
  });
}

function baueFallbackText({ anrede, ueberschrift, absaetze = [], infoFelder = [], aktion, hinweis, gruss }) {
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
  if (gruss) teile.push(gruss);
  return teile.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function renderSicher(vorlageId, betreff, parameter) {
  const fallbackText = baueFallbackText(parameter);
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
  return {
    vorlageId,
    betreff: einzeiligSicher(betreff, BETREFF_MAX),
    html,
    text,
    inlineBilder,
  };
}

/** 1. Registrierung: E-Mail-Adresse bestätigen (FRISTEN.verifizierung = 24 Stunden). */
export function registrierungMail(daten = {}, opt = {}) {
  const konfig = konfigAus(opt);
  const marke = markenName(konfig);
  const fristStunden = positiveGanzzahl(daten.fristStunden, 24);
  const aktion = sichereAktion("E-Mail-Adresse bestätigen", daten.link);
  const infoFelder = fristStunden
    ? [{ label: "Gültigkeit", wert: `${fristStunden} Stunden` }]
    : [];
  const absaetze = [
    `Bitte bestätigen Sie Ihre E-Mail-Adresse, um Ihre ${marke}-Registrierung fortzusetzen.`,
    fristStunden
      ? `Der Bestätigungslink gilt ${fristStunden} Stunden. Danach können Sie einen neuen Link anfordern.`
      : "Danach können Sie bei Bedarf einen neuen Bestätigungslink anfordern.",
  ];
  return renderSicher("registrierung", `${marke}: Bitte bestätigen Sie Ihre E-Mail-Adresse`, {
    vorlageId: "registrierung",
    typ: "extern",
    preheader: `Bitte bestätigen Sie Ihre E-Mail-Adresse für ${marke}.`,
    anlass: "Registrierung",
    anrede: neutraleOderBekannteAnrede(daten),
    ueberschrift: "Bitte bestätigen Sie Ihre E-Mail-Adresse",
    absaetze,
    infoFelder,
    ...(aktion ? { aktion } : {}),
    hinweis: "Wenn Sie sich nicht registriert haben, können Sie diese E-Mail ignorieren — es entsteht kein Konto und keine Kosten.",
    gruss: standardGruss(konfig),
    konfig,
  });
}

/** 2. Willkommen nach erfolgreicher Konto- oder Betriebsaktivierung. */
export function willkommenMail(daten = {}, opt = {}) {
  const konfig = konfigAus(opt);
  const marke = markenName(konfig);
  const betrieb = einzeiligSicher(daten.betrieb, GRENZE_BETRIEB);
  const aktion = sichereAktion(`${marke} öffnen`, daten.appUrl || (konfig && konfig.appUrl));
  const infoFelder = betrieb ? [{ label: "Betrieb", wert: betrieb }] : [];
  const absaetze = [
    betrieb
      ? `Ihr Konto für ${betrieb} ist bereit. Sie können sich ab sofort in ${marke} anmelden.`
      : `Ihr ${marke}-Konto ist bereit. Sie können sich ab sofort anmelden.`,
    "Bewahren Sie Ihre Zugangsdaten sicher auf und richten Sie — sofern angeboten — den zweiten Faktor ein.",
  ];
  return renderSicher("willkommen", `Willkommen bei ${marke}`, {
    vorlageId: "willkommen",
    typ: "betrieb",
    preheader: `Ihr ${marke}-Konto ist eingerichtet.`,
    anlass: "Willkommen",
    anrede: neutraleOderBekannteAnrede(daten),
    ueberschrift: `Willkommen bei ${marke}`,
    absaetze,
    infoFelder,
    ...(aktion ? { aktion } : {}),
    hinweis: "Bei Fragen erreichen Sie uns über die in der Fußzeile angegebene Kontaktadresse.",
    gruss: standardGruss(konfig),
    konfig,
  });
}

/** 3. Mailbestätigung: Bestätigungscode für Benachrichtigungsadresse (ohne Name, ohne Betrieb!). */
export function mailBestaetigungMail(daten = {}, opt = {}) {
  const konfig = konfigAus(opt);
  const marke = markenName(konfig);
  const code = einzeiligSicher(daten.code, GRENZE_CODE);
  const fristMinuten = positiveGanzzahl(daten.fristMinuten, 30);
  const aktion = sichereAktion(`${marke} öffnen`, daten.appUrl || (konfig && konfig.appUrl));
  const infoFelder = [
    { label: "Bestätigungscode", wert: code || "—" },
    ...(fristMinuten ? [{ label: "Gültigkeit", wert: `${fristMinuten} Minuten` }] : []),
  ];
  return renderSicher("mail_bestaetigung", `E-Mail-Adresse bestätigen — ${marke}`, {
    vorlageId: "mail_bestaetigung",
    typ: "mitarbeiter",
    preheader: `Ihr Bestätigungscode für ${marke}.`,
    anlass: "Adressbestätigung",
    anrede: anredeZeile({ stil: "sie" }),
    ueberschrift: "E-Mail-Adresse bestätigen",
    absaetze: [
      `Diese E-Mail-Adresse wurde in ${marke} für Benachrichtigungen eingetragen.`,
      "Bitte geben Sie den folgenden Code angemeldet in der Anwendung bei Ihrer E-Mail-Adresse ein.",
    ],
    infoFelder,
    ...(aktion ? { aktion } : {}),
    hinweis: "Haben Sie diese Bestätigung nicht angefordert? Dann ignorieren Sie diese E-Mail — ohne den Code wird nichts bestätigt.",
    gruss: standardGruss(konfig),
    konfig,
  });
}

/** 4. Einladung in einen Betrieb (FRISTEN.einladung = 7 Tage). */
export function einladungMail(daten = {}, opt = {}) {
  const konfig = konfigAus(opt);
  const marke = markenName(konfig);
  const betrieb = einzeiligSicher(daten.betrieb, GRENZE_BETRIEB) || marke;
  const fristTage = positiveGanzzahl(daten.fristTage, 7);
  const aktion = sichereAktion("Einladung annehmen", daten.link);
  const infoFelder = [
    { label: "Betrieb", wert: betrieb },
    ...(fristTage ? [{ label: "Gültigkeit", wert: fristTage === 1 ? "1 Tag" : `${fristTage} Tage` }] : []),
  ];
  return renderSicher("einladung", `Einladung zu ${marke} — ${betrieb}`, {
    vorlageId: "einladung",
    typ: "mitarbeiter",
    preheader: `${betrieb} lädt Sie zu ${marke} ein.`,
    anlass: "Einladung",
    anrede: neutraleOderBekannteAnrede(daten),
    ueberschrift: `Einladung zu ${marke}`,
    absaetze: [
      `${betrieb} lädt Sie zu ${marke} ein, der Dienstplanung Ihres Betriebs.`,
      fristTage
        ? `Über den folgenden Link richten Sie Ihren persönlichen Zugang ein. Der Link gilt ${fristTage === 1 ? "1 Tag" : `${fristTage} Tage`} und genau einmal.`
        : "Über den folgenden Link richten Sie Ihren persönlichen Zugang ein. Der Link gilt genau einmal.",
    ],
    infoFelder,
    ...(aktion ? { aktion } : {}),
    hinweis: "Dieser Link ist nur für Sie bestimmt. Bitte geben Sie ihn nicht weiter. "
      + "Wenn Sie keine Einladung erwartet haben, ignorieren Sie diese Nachricht oder wenden Sie sich an Ihre Organisationsleitung.",
    gruss: standardGruss(konfig),
    konfig,
  });
}

/** 5. Zugang einrichten / erstes Passwort (FRISTEN.einrichten = 15 Minuten). */
export function zugangEinrichtungMail(daten = {}, opt = {}) {
  const konfig = konfigAus(opt);
  const marke = markenName(konfig);
  const betrieb = einzeiligSicher(daten.betrieb, GRENZE_BETRIEB);
  const fristMinuten = positiveGanzzahl(daten.fristMinuten, 15);
  const aktion = sichereAktion("Zugang einrichten", daten.link);
  const infoFelder = [
    ...(betrieb ? [{ label: "Betrieb", wert: betrieb }] : []),
    ...(fristMinuten ? [{ label: "Gültigkeit", wert: `${fristMinuten} Minuten` }] : []),
  ];
  return renderSicher("zugang_einrichtung", `${marke}: Zugang einrichten`, {
    vorlageId: "zugang_einrichtung",
    typ: "mitarbeiter",
    preheader: `Schließen Sie die Einrichtung Ihres ${marke}-Zugangs ab.`,
    anlass: "Zugangseinrichtung",
    anrede: neutraleOderBekannteAnrede(daten),
    ueberschrift: "Ihren Zugang einrichten",
    absaetze: [
      betrieb
        ? `Für Ihren Zugang bei ${betrieb} in ${marke} steht der nächste Einrichtungsschritt bereit.`
        : `Für Ihren ${marke}-Zugang steht der nächste Einrichtungsschritt bereit.`,
      fristMinuten
        ? `Schließen Sie die Einrichtung über den folgenden Link ab. Der Link gilt ${fristMinuten} Minuten und nur einmal.`
        : "Schließen Sie die Einrichtung über den folgenden Link ab. Der Link gilt nur einmal.",
    ],
    infoFelder,
    ...(aktion ? { aktion } : {}),
    hinweis: "Bitte geben Sie diesen Link nicht weiter. Falls Sie keine Zugangseinrichtung erwartet haben, ignorieren Sie diese E-Mail und informieren Sie Ihre Organisationsleitung.",
    gruss: standardGruss(konfig),
    konfig,
  });
}

/** 6. Kontowiederherstellung: "anfrage" (Link, 30 Min.) oder "geaendert" (bewusst ohne Link!). */
export function kontowiederherstellungMail(daten = {}, opt = {}) {
  const konfig = konfigAus(opt);
  const marke = markenName(konfig);
  const variante = daten.variante === "geaendert" ? "geaendert" : "anfrage";

  if (variante === "geaendert") {
    return renderSicher("kontowiederherstellung", `${marke}: Ihr Passwort wurde geändert`, {
      vorlageId: "kontowiederherstellung",
      typ: "extern",
      preheader: `Das Passwort Ihres ${marke}-Kontos wurde geändert.`,
      anlass: "Sicherheitshinweis",
      anrede: neutraleOderBekannteAnrede(daten),
      ueberschrift: "Ihr Passwort wurde geändert",
      absaetze: [
        `Das Passwort Ihres ${marke}-Kontos wurde eben über den Link zum Zurücksetzen neu festgelegt. Alle Geräte dieses Kontos wurden dabei abgemeldet.`,
        "Waren Sie das? Dann ist nichts weiter zu tun.",
        "Waren Sie es nicht? 1. Legen Sie sofort ein neues Passwort fest („Passwort vergessen?“ auf der Anmeldeseite). "
          + "2. Sichern Sie Ihr E-Mail-Postfach, indem Sie dessen Passwort ändern. "
          + "3. Richten Sie den zweiten Faktor ein, falls noch nicht geschehen, und informieren Sie Ihre Organisationsleitung.",
      ],
      hinweis: "Diese E-Mail enthält bewusst keinen Link.",
      gruss: standardGruss(konfig),
      konfig,
    });
  }

  const fristMinuten = positiveGanzzahl(daten.fristMinuten, 30);
  const aktion = sichereAktion("Neues Passwort festlegen", daten.link);
  const infoFelder = fristMinuten
    ? [{ label: "Gültigkeit", wert: `${fristMinuten} Minuten` }]
    : [];
  return renderSicher("kontowiederherstellung", `${marke}: Passwort zurücksetzen`, {
    vorlageId: "kontowiederherstellung",
    typ: "extern",
    preheader: `Für Ihr ${marke}-Konto wurde ein neues Passwort angefordert.`,
    anlass: "Kontowiederherstellung",
    anrede: neutraleOderBekannteAnrede(daten),
    ueberschrift: "Passwort zurücksetzen",
    absaetze: [
      `Für Ihr ${marke}-Konto wurde ein neues Passwort angefordert. Über den folgenden Link legen Sie es fest.`,
      fristMinuten
        ? `Der Link gilt ${fristMinuten} Minuten und nur einmal. Danach werden alle Geräte dieses Kontos abgemeldet. Ein eingerichteter zweiter Faktor bleibt bestehen.`
        : "Der Link gilt nur einmal. Danach werden alle Geräte dieses Kontos abgemeldet. Ein eingerichteter zweiter Faktor bleibt bestehen.",
    ],
    infoFelder,
    ...(aktion ? { aktion } : {}),
    hinweis: "Wenn Sie das nicht angefordert haben, ignorieren Sie diese E-Mail — Ihr Passwort bleibt unverändert.",
    gruss: standardGruss(konfig),
    konfig,
  });
}

/** 7. Sicherheitsbenachrichtigung zum zweiten Faktor (bewusst ohne Link, Code, Name oder Betrieb). */
export function sicherheit2faMail(daten = {}, opt = {}) {
  const konfig = konfigAus(opt);
  const marke = markenName(konfig);
  const ereignis = daten.ereignis === "code" || daten.ereignis === "gewechselt" ? daten.ereignis : "eingerichtet";

  const texte = {
    code: {
      betreff: `${marke}: Code zur Einrichtung des zweiten Faktors ausgestellt`,
      ueberschrift: "Einrichtungscode für den zweiten Faktor ausgestellt",
      absaetze: [
        "Für Ihr Konto wurde eben ein Code zur Einrichtung des zweiten Faktors (Authenticator-App) ausgestellt.",
        "Er gilt 72 Stunden und nur zusammen mit Ihrer E-Mail-Adresse und Ihrem Passwort.",
      ],
    },
    gewechselt: {
      betreff: `${marke}: Gerät für den zweiten Faktor gewechselt`,
      ueberschrift: "Gerät für den zweiten Faktor gewechselt",
      absaetze: [
        "Für Ihr Konto wurde eben das Gerät des zweiten Faktors gewechselt.",
        "Das bisherige Gerät und die bisherigen Wiederherstellungscodes gelten nicht mehr; alle Sitzungen wurden beendet.",
      ],
    },
    eingerichtet: {
      betreff: `${marke}: Zweiter Faktor eingerichtet`,
      ueberschrift: "Zweiter Faktor eingerichtet",
      absaetze: [
        "Für Ihr Konto wurde eben der zweite Faktor (Authenticator-App) eingerichtet.",
        "Ab jetzt gehört zu jeder Anmeldung der Code aus der App; alle bisherigen Sitzungen wurden beendet.",
      ],
    },
  };
  const auswahl = texte[ereignis];
  return renderSicher("sicherheit_2fa", auswahl.betreff, {
    vorlageId: "sicherheit_2fa",
    typ: "extern",
    preheader: auswahl.ueberschrift,
    anlass: "Sicherheitshinweis",
    anrede: anredeZeile({ stil: "sie" }),
    ueberschrift: auswahl.ueberschrift,
    absaetze: [
      ...auswahl.absaetze,
      "Waren Sie es nicht? Ändern Sie sofort Ihr Passwort und informieren Sie Ihre Organisationsleitung (beziehungsweise den Betreiber, wenn Sie selbst die Leitung sind).",
    ],
    hinweis: "Diese Nachricht enthält bewusst keinen Link und keinen Code.",
    gruss: standardGruss(konfig),
    konfig,
  });
}

/** 8. Sicherheitsbenachrichtigung bei Verlustfall (bewusst ohne Link und ohne Code). */
export function sicherheitVerlustMail(daten = {}, opt = {}) {
  const konfig = konfigAus(opt);
  const marke = markenName(konfig);
  const ereignis = daten.ereignis === "eingeloest" || daten.ereignis === "vertretungsfall"
    ? daten.ereignis
    : "eroeffnet";
  const fall = einzeiligSicher(daten.fall, GRENZE_FALL);
  const infoFelder = fall ? [{ label: "Fallkennung", wert: fall }] : [];
  const fallBezug = fall ? ` (Fall ${fall})` : "";

  const texte = {
    vertretungsfall: {
      betreff: `${marke}: Vertretungsfall in Ihrem Betrieb eröffnet`,
      ueberschrift: "Vertretungsfall eröffnet",
      absaetze: [
        `In Ihrem Betrieb wurde für einen Zugang der Leitung der Verlust des zweiten Faktors gemeldet${fallBezug}.`,
        "Weil es weniger als zwei weitere Leitungen gibt, gibt eine hinterlegte Vertretung mit frei — frühestens 24 Stunden nach der Eröffnung. Sie erhalten diese Nachricht als Vertragsadresse des Betriebs.",
        `Ist Ihnen dieser Fall nicht bekannt? Wenden Sie sich an Ihre Organisationsleitung oder an den Betreiber, damit der Fall${fall ? ` ${fall}` : ""} abgelehnt wird.`,
      ],
    },
    eingeloest: {
      betreff: `${marke}: Zweiter Faktor Ihres Zugangs wurde ersetzt`,
      ueberschrift: "Zweiter Faktor wurde ersetzt",
      absaetze: [
        `Für Ihren Zugangscode wurde der Verlustfall${fall ? ` ${fall}` : ""} abgeschlossen: Der bisherige zweite Faktor (Authenticator-App) gilt nicht mehr, ein neuer wird gerade eingerichtet.`,
        "Waren Sie das? Dann bestätigen Sie die Einrichtung mit dem ersten Code aus Ihrer neuen App.",
        "Waren Sie es nicht? Wenden Sie sich sofort an Ihre Organisationsleitung: Sie sperrt diesen Zugangscode und gibt Ihnen einen neuen. Bis dahin gilt Ihr Zugang als gefährdet.",
      ],
    },
    eroeffnet: {
      betreff: `${marke}: Verlust des zweiten Faktors gemeldet`,
      ueberschrift: "Verlust des zweiten Faktors gemeldet",
      absaetze: [
        `Für Ihren Zugangscode wurde eben der Verlust des zweiten Faktors gemeldet${fallBezug}. Alle Sitzungen dieses Zugangs wurden beendet.`,
        "Zwei Leitungen Ihres Betriebs müssen den Fall nach einer Identitätsprüfung freigeben, bevor ein neuer Faktor eingerichtet werden kann.",
        "Waren Sie das? Dann ist nichts weiter zu tun — melden Sie sich zur Identitätsprüfung bei Ihrer Leitung.",
        `Waren Sie es nicht? 1. Melden Sie sich mit Ihrem Zugangscode und dem Code aus Ihrer App an — das zieht den Fall sofort zurück. 2. Informieren Sie Ihre Organisationsleitung, damit sie den Fall${fall ? ` ${fall}` : ""} ablehnt und Ihren Zugangscode ersetzt.`,
      ],
    },
  };
  const auswahl = texte[ereignis];
  return renderSicher("sicherheit_verlust", auswahl.betreff, {
    vorlageId: "sicherheit_verlust",
    typ: "mitarbeiter",
    preheader: auswahl.ueberschrift,
    anlass: "Sicherheitshinweis",
    anrede: anredeZeile({ stil: "sie" }),
    ueberschrift: auswahl.ueberschrift,
    absaetze: auswahl.absaetze,
    infoFelder,
    hinweis: "Diese Nachricht enthält bewusst keinen Link und keinen Code.",
    gruss: standardGruss(konfig),
    konfig,
  });
}

/** 9. Sicherheitsbenachrichtigung bei geänderter Kontoeinstellung (bewusst ohne Link und ohne Code). */
export function sicherheitEinstellungMail(daten = {}, opt = {}) {
  const konfig = konfigAus(opt);
  const marke = markenName(konfig);
  const aenderung = einzeiligSicher(daten.aenderung, GRENZE_AENDERUNG) || "Sicherheitseinstellung Ihres Kontos";
  const zeitpunkt = einzeiligSicher(daten.zeitpunkt, GRENZE_ZEIT);
  const infoFelder = [
    { label: "Einstellung", wert: aenderung },
    ...(zeitpunkt ? [{ label: "Zeitpunkt", wert: zeitpunkt }] : []),
  ];
  return renderSicher("sicherheit_einstellung", `${marke}: Sicherheitseinstellung geändert`, {
    vorlageId: "sicherheit_einstellung",
    typ: "extern",
    preheader: `An Ihrem ${marke}-Konto wurde eine Sicherheitseinstellung geändert.`,
    anlass: "Sicherheitshinweis",
    anrede: neutraleOderBekannteAnrede(daten),
    ueberschrift: "Sicherheitseinstellung geändert",
    absaetze: [
      `An Ihrem ${marke}-Konto wurde eine sicherheitsrelevante Einstellung geändert.`,
      "Waren Sie das? Dann ist nichts weiter zu tun.",
      "Waren Sie es nicht? Ändern Sie sofort Ihr Passwort, prüfen Sie Ihre Sitzungen und informieren Sie Ihre Organisationsleitung beziehungsweise den Betreiber.",
    ],
    infoFelder,
    hinweis: "Diese Nachricht enthält bewusst keinen Link und keinen Code.",
    gruss: standardGruss(konfig),
    konfig,
  });
}

/** Registry aller 9 Konto-E-Mail-Vorlagen. */
export const KONTO_VORLAGEN = Object.freeze({
  registrierung: registrierungMail,
  willkommen: willkommenMail,
  mail_bestaetigung: mailBestaetigungMail,
  einladung: einladungMail,
  zugang_einrichtung: zugangEinrichtungMail,
  kontowiederherstellung: kontowiederherstellungMail,
  sicherheit_2fa: sicherheit2faMail,
  sicherheit_verlust: sicherheitVerlustMail,
  sicherheit_einstellung: sicherheitEinstellungMail,
});

/**
 * Baut eine Konto-E-Mail anhand ihrer Vorlagen-ID (fail-closed bei unbekannter ID).
 * @param {string} vorlageId
 * @param {Record<string, unknown>} [daten]
 * @param {{ konfig?: Record<string, any> } | Record<string, any>} [opt]
 */
export function baueKontoMail(vorlageId, daten = {}, opt = {}) {
  if (typeof vorlageId !== "string" || !Object.hasOwn(KONTO_VORLAGEN, vorlageId)) {
    throw new Error(`Unbekannte Konto-Vorlage: ${String(vorlageId)}`);
  }
  return KONTO_VORLAGEN[vorlageId](daten, opt);
}
