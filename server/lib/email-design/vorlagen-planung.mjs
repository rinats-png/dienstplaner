/* ==========================================================================
   CRYSTAL E-MAIL-DESIGN — VORLAGEN DIENSTPLANUNG

   Alle 8 Mitarbeiter-Vorlagen arbeiten streng nach dem Allowlist-Prinzip:
   - Du-Ansprache ausschließlich über anredeZeile({ stil: "du", ... }).
   - 100 % frei von Art.-9-Daten, Gesundheits-/Diagnosehinweisen, MuSchG-
     Merkmalen, Patienten-/Klientendaten, Namen Dritter und Schichtdetails
     (Datensparsamkeit Art. 5 Abs. 1 lit. c, Art. 32 DSGVO; wie
     server/lib/zustellregeln.mjs, RB-4).
   - Verweis ausschließlich in die authentifizierte Anwendung (ohne Query-
     oder Hash-Parameter, damit keine Kennungen oder Details in URLs landen).
   - Alle Texte werden als Klartext an baueEmailLayout() übergeben; HTML-
     Escaping übernimmt layout.mjs.
   ========================================================================== */

import { baueEmailLayout, anredeZeile, sichereUrl } from "./layout.mjs";
import { emailKonfig } from "./konfig.mjs";

const STANDARD_APP_URL = "https://app.centric-dienstplanung.de";
const MONAT_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
// eslint-disable-next-line no-control-regex -- Steuerzeichen müssen gezielt entfernt werden
const STEUERZEICHEN_RE = /[\u0000-\u001f\u007f-\u009f\u{2028}-\u{202e}\u{2066}-\u{2069}]+/gu;

const ERINNERUNG_THEMEN = Object.freeze({
  allgemein: {
    ueberschrift: "Kurze Erinnerung für dich",
    absatz: "In CENTRIC wartet eine Aufgabe oder ein Hinweis auf deine Durchsicht. Bitte öffne die Anwendung, um den aktuellen Stand zu sehen.",
    aktionLabel: "In CENTRIC ansehen",
  },
  planung: {
    ueberschrift: "Erinnerung zur Dienstplanung",
    absatz: "Für die laufende Planung ist in CENTRIC ein Schritt offen. Bitte melde dich an, um die Einzelheiten in deinem Bereich zu prüfen.",
    aktionLabel: "Dienstplanung öffnen",
  },
  rueckmeldung: {
    ueberschrift: "Deine Rückmeldung ist gefragt",
    absatz: "In CENTRIC liegt ein Vorgang bereit, der auf deine Rückmeldung wartet. Bitte sieh ihn dir nach der Anmeldung an.",
    aktionLabel: "Rückmeldung öffnen",
  },
  fristen: {
    ueberschrift: "Erinnerung an eine offene Frist",
    absatz: "In CENTRIC steht eine Frist oder ein Terminhinweis für dich bereit. Bitte prüfe den aktuellen Stand nach der Anmeldung.",
    aktionLabel: "Hinweise in CENTRIC öffnen",
  },
});

/** Einzeiliger, steuerzeichenfreier Klartext (ohne Header-Injection). */
function einzeilig(wert, max = 120) {
  if (typeof wert !== "string") return "";
  return wert.replace(STEUERZEICHEN_RE, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Sicherer Betriebsname für Betreff und neutrales Infofeld. */
function betriebsLabel(daten) {
  return einzeilig(daten && (daten.betriebName ?? daten.betrieb), 80);
}

/** Formatiert ausschließlich JJJJ-MM als MM/JJJJ (keine Schichtdaten). */
function monatHinweis(wert) {
  if (typeof wert !== "string") return "";
  const m = MONAT_RE.exec(wert.trim());
  return m ? `${m[2]}/${m[1]}` : "";
}

/**
 * Validiert den Link in die authentifizierte App. Query und Hash werden
 * bewusst verworfen, damit niemals Token, Namen oder Fachdaten in Links
 * landen; unzulässige Schemata werden über sichereUrl() abgewiesen.
 */
function appLink(daten, konfig) {
  const roh = (daten && typeof daten.appUrl === "string" && daten.appUrl.trim())
    || (konfig && (konfig.appUrl || konfig.anwendungsAdresse || konfig.basisUrl))
    || STANDARD_APP_URL;
  const geprueft = sichereUrl(String(roh).trim());
  if (!geprueft) return undefined;
  try {
    const u = new URL(geprueft);
    if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
    u.search = "";
    u.hash = "";
    const bereinigt = u.pathname === "/" ? u.origin : `${u.origin}${u.pathname}`;
    return sichereUrl(bereinigt) || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Baut eine streng datensparsame Mitarbeiter-E-Mail im Crystal-1.5-Layout.
 * Es werden ausschließlich ausdrücklich übergebene Allowlist-Werte verwendet;
 * beliebige Zusatzfelder aus `daten` (z. B. grund, diagnose, schicht, patient,
 * notiz, titel, text) werden vollständig ignoriert.
 */
function erstellePlanungsMail({ vorlageId, htmlVorlageId = undefined, betreffTitel, preheader, anlass, ueberschrift, absaetze, aktionLabel, extraFelder = [], daten, konfig }) {
  const d = daten && typeof daten === "object" ? daten : {};
  const k = konfig && typeof konfig === "object" ? konfig : emailKonfig();
  const betrieb = betriebsLabel(d);
  const name = einzeilig(d.vorname ?? d.empfaengerName ?? d.name, 100);
  const anredeWert = einzeilig(d.anrede, 40);
  const url = appLink(d, k);

  const infoFelder = [];
  if (betrieb) infoFelder.push({ label: "Betrieb", wert: betrieb });
  for (const feld of extraFelder) {
    if (feld && feld.label && feld.wert) infoFelder.push(feld);
  }

  const betreff = einzeilig(`${betreffTitel} — ${betrieb || "CENTRIC"}`, 180);
  const anrede = anredeZeile({
    stil: "du",
    ...(name ? { name } : {}),
    ...(anredeWert ? { anrede: anredeWert } : {}),
  });

  const ergebnis = baueEmailLayout({
    vorlageId: htmlVorlageId || vorlageId,
    typ: "mitarbeiter",
    preheader,
    anlass,
    anrede,
    ueberschrift,
    absaetze,
    ...(infoFelder.length ? { infoFelder } : {}),
    ...(url ? { aktion: { label: aktionLabel, url } } : {}),
    hinweis: "Aus Datenschutzgründen enthält diese E-Mail keine Schicht-, Personen- oder Gesundheitsdetails. Welche Benachrichtigungen du bekommst, stellst du in CENTRIC unter „Mehr“ ein.",
    gruss: "Viele Grüße\nDein CENTRIC-Team",
    konfig: k,
    textFooterOhneUrls: true,
  });

  return {
    vorlageId,
    betreff,
    html: ergebnis.html,
    text: ergebnis.text,
    inlineBilder: Array.isArray(ergebnis.inlineBilder) ? ergebnis.inlineBilder : [],
  };
}

/** Stabile Kennungen aller 8 Planungs-Vorlagen. */
export const PLANUNG_VORLAGEN_IDS = Object.freeze([
  "plan_veroeffentlicht",
  "plan_geaendert",
  "antrag_entschieden",
  "abwesenheit_hinweis",
  "diensttausch",
  "krankmeldung_hinweis",
  "einspringen_angebot",
  "erinnerung",
]);

/** Alle 8 datensparsamen Vorlagen für die Dienstplanung (Du-Ansprache). */
export const PLANUNG_VORLAGEN = Object.freeze({
  plan_veroeffentlicht: (daten = {}, konfig = emailKonfig()) => {
    const monat = monatHinweis(daten && daten.monat);
    return erstellePlanungsMail({
      vorlageId: "plan_veroeffentlicht",
      betreffTitel: "Monatsplan freigegeben",
      preheader: "Ein Dienstplan wurde in CENTRIC freigegeben.",
      anlass: "Dienstplanung",
      ueberschrift: "Dein Dienstplan ist freigegeben",
      absaetze: [
        "Ein neuer Dienstplan wurde in CENTRIC veröffentlicht und steht für dich bereit.",
        "Bitte melde dich in CENTRIC an, um deinen persönlichen Stand sicher einzusehen.",
      ],
      extraFelder: monat ? [{ label: "Zeitraum", wert: monat }] : [],
      aktionLabel: "Dienstplan öffnen",
      daten,
      konfig,
    });
  },

  plan_geaendert: (daten = {}, konfig = emailKonfig()) => {
    const vorlaeufig = !!(daten && daten.vorlaeufig === true);
    const monat = monatHinweis(daten && daten.monat);
    const extraFelder = [{ label: "Status", wert: vorlaeufig ? "Vorläufig" : "Verbindlich" }];
    if (monat) extraFelder.push({ label: "Zeitraum", wert: monat });
    return erstellePlanungsMail({
      vorlageId: "plan_geaendert",
      betreffTitel: vorlaeufig ? "Dienstplan geändert (vorläufig)" : "Dienstplan geändert",
      preheader: "Dein Dienstplan wurde in CENTRIC aktualisiert.",
      anlass: "Dienstplanung",
      ueberschrift: vorlaeufig ? "Vorläufige Änderung im Dienstplan" : "Dein Dienstplan wurde geändert",
      absaetze: [
        vorlaeufig
          ? "In deinem Dienstplan gibt es eine vorläufige Änderung. Bitte sieh dir den aktuellen Stand in CENTRIC an."
          : "Dein Dienstplan wurde aktualisiert. Bitte öffne CENTRIC, um deinen aktuellen Stand zu prüfen.",
        "Einzelheiten findest du ausschließlich nach deiner Anmeldung in der Anwendung.",
      ],
      extraFelder,
      aktionLabel: "Änderung in CENTRIC prüfen",
      daten,
      konfig,
    });
  },

  antrag_entschieden: (daten = {}, konfig = emailKonfig()) => erstellePlanungsMail({
    vorlageId: "antrag_entschieden",
    betreffTitel: "Antrag entschieden",
    preheader: "Zu deinem Antrag liegt eine Entscheidung in CENTRIC vor.",
    anlass: "Antrag",
    ueberschrift: "Dein Antrag wurde entschieden",
    absaetze: [
      "Zu einem deiner Anträge liegt eine neue Entscheidung vor.",
      "Das Ergebnis und alle weiteren Details siehst du erst nach deiner Anmeldung in CENTRIC.",
    ],
    aktionLabel: "Antrag in CENTRIC öffnen",
    daten,
    konfig,
  }),

  abwesenheit_hinweis: (daten = {}, konfig = emailKonfig()) => erstellePlanungsMail({
    vorlageId: "abwesenheit_hinweis",
    betreffTitel: "Hinweis zur Abwesenheit",
    preheader: "In CENTRIC liegt ein neuer Hinweis zu einer Abwesenheit vor.",
    anlass: "Abwesenheit",
    ueberschrift: "Neuer Hinweis zur Abwesenheit",
    absaetze: [
      "In CENTRIC wurde ein neuer Hinweis zu einer Abwesenheit hinterlegt.",
      "Bitte öffne die Anwendung nach deiner Anmeldung, um die zuständigen Angaben einzusehen.",
    ],
    aktionLabel: "Hinweis in CENTRIC öffnen",
    daten,
    konfig,
  }),

  diensttausch: (daten = {}, konfig = emailKonfig()) => erstellePlanungsMail({
    vorlageId: "diensttausch",
    betreffTitel: "Hinweis zum Diensttausch",
    preheader: "Es gibt Neuigkeiten zu einem Diensttausch in CENTRIC.",
    anlass: "Diensttausch",
    ueberschrift: "Neues zum Diensttausch",
    absaetze: [
      "Zu einem Diensttausch liegt eine neue Anfrage oder Rückmeldung in CENTRIC für dich vor.",
      "Bitte melde dich an, um die Angaben zu prüfen und bei Bedarf direkt zu antworten.",
    ],
    aktionLabel: "Diensttausch in CENTRIC öffnen",
    daten,
    konfig,
  }),

  /* RB-4: bewusst ohne „krank“, ohne Namen, Tag, Grund oder
     Gesundheitsbezug — auch im HTML-Attribut data-vorlage neutralisiert. */
  krankmeldung_hinweis: (daten = {}, konfig = emailKonfig()) => erstellePlanungsMail({
    vorlageId: "krankmeldung_hinweis",
    htmlVorlageId: "abwesenheit_hinweis",
    betreffTitel: "Neue Meldung zur Abwesenheit",
    preheader: "In CENTRIC liegt eine neue Meldung zur Abwesenheit vor.",
    anlass: "Meldung",
    ueberschrift: "Neue Meldung zur Abwesenheit",
    absaetze: [
      "In CENTRIC ist eine neue Meldung zur Abwesenheit eingegangen.",
      "Bitte öffne die Anwendung nach deiner Anmeldung, um die für deine Rolle vorgesehenen Informationen einzusehen.",
    ],
    aktionLabel: "Meldung in CENTRIC öffnen",
    daten,
    konfig,
  }),

  einspringen_angebot: (daten = {}, konfig = emailKonfig()) => erstellePlanungsMail({
    vorlageId: "einspringen_angebot",
    betreffTitel: "Dringende Anfrage",
    preheader: "In CENTRIC liegt eine Anfrage zur Unterstützung vor.",
    anlass: "Dringende Anfrage",
    ueberschrift: "Es gibt eine dringende Anfrage",
    absaetze: [
      "In deinem Bereich liegt eine offene Anfrage zur Unterstützung vor.",
      "Ob sie für dich passt, prüfst du einfach und unverbindlich nach deiner Anmeldung in CENTRIC.",
    ],
    aktionLabel: "Anfrage in CENTRIC öffnen",
    daten,
    konfig,
  }),

  erinnerung: (daten = {}, konfig = emailKonfig()) => {
    const schluessel = daten && typeof daten.thema === "string" ? daten.thema.trim() : "allgemein";
    const inhalt = Object.prototype.hasOwnProperty.call(ERINNERUNG_THEMEN, schluessel)
      ? ERINNERUNG_THEMEN[schluessel]
      : ERINNERUNG_THEMEN.allgemein;
    return erstellePlanungsMail({
      vorlageId: "erinnerung",
      betreffTitel: "Erinnerung",
      preheader: "In CENTRIC liegt eine Erinnerung für dich bereit.",
      anlass: "Erinnerung",
      ueberschrift: inhalt.ueberschrift,
      absaetze: [inhalt.absatz],
      aktionLabel: inhalt.aktionLabel,
      daten,
      konfig,
    });
  },
});

/**
 * Rendert eine einzelne Planungs-Vorlage per Kennung.
 * @param {string} vorlageId
 * @param {Record<string, unknown>} [daten]
 * @param {Record<string, unknown>} [konfig]
 */
export function renderePlanungVorlage(vorlageId, daten = {}, konfig = emailKonfig()) {
  if (!Object.prototype.hasOwnProperty.call(PLANUNG_VORLAGEN, vorlageId)) {
    throw new RangeError("Unbekannte Planungs-Vorlage.");
  }
  return PLANUNG_VORLAGEN[vorlageId](daten, konfig);
}
