/* ==========================================================================
   CRYSTAL E-MAIL-DESIGN — VORLAGEN ABRECHNUNG & VERTRAG

   Alle 8 kaufmännischen Vorlagen:
   - Durchgängig formelle Sie-Ansprache über anredeZeile({ stil: "sie", ... }).
   - Keine erfundenen Rechtsform-, Register-, Steuer- oder Bankangaben
     (Produktentscheidung B06): Es werden ausschließlich ausdrücklich
     übergebene bzw. konfigurierte Angaben verwendet.
   - `rechnung_versand` enthält einen ausdrücklichen Hinweis auf die
     beigefügten PDF- bzw. XRechnung-Dateien (XML).
   - Alle Werte werden als bereinigter Klartext an baueEmailLayout() gegeben.
   ========================================================================== */

import { baueEmailLayout, anredeZeile, sichereUrl } from "./layout.mjs";
import { emailKonfig } from "./konfig.mjs";

const STANDARD_APP_URL = "https://app.centric-dienstplanung.de";
const DATUM_ISO_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONAT_ISO_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
// eslint-disable-next-line no-control-regex -- Steuerzeichen müssen gezielt entfernt werden
const STEUERZEICHEN_RE = /[\u0000-\u001f\u007f-\u009f\u{2028}-\u{202e}\u{2066}-\u{2069}]+/gu;
const EUR_FORMAT = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });

function einzeilig(wert, max = 140) {
  if (typeof wert !== "string") return "";
  return wert.replace(STEUERZEICHEN_RE, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function mehrzeiligKurz(wert, max = 400) {
  if (typeof wert !== "string") return "";
  return wert
    .replace(/\r\n|\r/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u{202a}-\u{202e}\u{2066}-\u{2069}]+/gu, " ") // eslint-disable-line no-control-regex
    .trim()
    .slice(0, max);
}

function datumDeutsch(wert) {
  if (typeof wert !== "string") return "";
  const s = wert.trim();
  const iso = DATUM_ISO_RE.exec(s);
  if (iso) return `${iso[3]}.${iso[2]}.${iso[1]}`;
  const mon = MONAT_ISO_RE.exec(s);
  if (mon) return `${mon[2]}/${mon[1]}`;
  return "";
}

function betragText(daten, feldText = "betrag", feldCent = "betragCent", feldEuro = "betragEuro") {
  if (daten && typeof daten[feldText] === "string") {
    const sauber = einzeilig(daten[feldText], 40);
    if (sauber) return sauber;
  }
  if (daten && Number.isInteger(daten[feldCent]) && daten[feldCent] >= 0 && daten[feldCent] <= 1_000_000_000) {
    return EUR_FORMAT.format(daten[feldCent] / 100);
  }
  if (daten && typeof daten[feldEuro] === "number" && Number.isFinite(daten[feldEuro]) && daten[feldEuro] >= 0 && daten[feldEuro] <= 10_000_000) {
    return EUR_FORMAT.format(daten[feldEuro]);
  }
  return "";
}

function anbieterName(daten, konfig) {
  return einzeilig(
    (daten && daten.anbieter && daten.anbieter.name) || (konfig && (konfig.marke || konfig.anbieterName)),
    120,
  ) || "CENTRIC";
}

function kundenbereichUrl(daten, konfig) {
  const roh = (daten && typeof daten.url === "string" && daten.url.trim())
    || (konfig && (konfig.appUrl || konfig.anwendungsAdresse || konfig.basisUrl))
    || STANDARD_APP_URL;
  return sichereUrl(String(roh).trim()) || undefined;
}

function erstelleAbrechnungsMail({
  vorlageId,
  betreff,
  preheader,
  anlass,
  ueberschrift,
  absaetze,
  infoFelder = [],
  aktionLabel,
  hinweis,
  daten,
  konfig,
}) {
  const d = daten && typeof daten === "object" ? daten : {};
  const k = konfig && typeof konfig === "object" ? konfig : emailKonfig();
  const absender = anbieterName(d, k);
  const name = einzeilig(d.empfaengerName ?? d.ansprechpartner ?? d.name, 120);
  const anredeWert = einzeilig(d.anrede, 40);
  const url = kundenbereichUrl(d, k);
  const felder = infoFelder.filter((f) => f && f.label && f.wert);

  const anrede = anredeZeile({
    stil: "sie",
    ...(name ? { name } : {}),
    ...(anredeWert ? { anrede: anredeWert } : {}),
  });

  const ergebnis = baueEmailLayout({
    vorlageId,
    typ: "extern",
    preheader,
    anlass,
    anrede,
    ueberschrift,
    absaetze: absaetze.filter(Boolean),
    ...(felder.length ? { infoFelder: felder } : {}),
    ...(url && aktionLabel ? { aktion: { label: aktionLabel, url } } : {}),
    ...(hinweis ? { hinweis } : {}),
    gruss: `Mit freundlichen Grüßen\nIhr ${absender}-Team`,
    konfig: k,
  });

  return {
    vorlageId,
    betreff: einzeilig(betreff, 180),
    html: ergebnis.html,
    text: ergebnis.text,
    inlineBilder: Array.isArray(ergebnis.inlineBilder) ? ergebnis.inlineBilder : [],
  };
}

/** Stabile Kennungen aller 8 Abrechnungs- und Vertrags-Vorlagen. */
export const ABRECHNUNG_VORLAGEN_IDS = Object.freeze([
  "vertrag_kommunikation",
  "buchung_bestaetigung",
  "paket_aenderung",
  "rechnung_versand",
  "zahlungseingang",
  "zahlungserinnerung",
  "mahnung",
  "kuendigung_vertragsende",
]);

/** Alle 8 kaufmännischen Vorlagen (Sie-Ansprache, ohne erfundene Gesellschaftsdaten). */
export const ABRECHNUNG_VORLAGEN = Object.freeze({
  vertrag_kommunikation: (daten = {}, konfig = emailKonfig()) => {
    const vertragNr = einzeilig(daten.vertragNr, 80);
    const thema = einzeilig(daten.thema, 100);
    const nachricht = mehrzeiligKurz(daten.zusammenfassung, 500);
    const frist = datumDeutsch(daten.frist);
    const organisation = einzeilig(daten.organisation ?? daten.betrieb, 120);

    const infoFelder = [];
    if (organisation) infoFelder.push({ label: "Betrieb", wert: organisation });
    if (vertragNr) infoFelder.push({ label: "Vertragsnummer", wert: vertragNr });
    if (frist) infoFelder.push({ label: "Frist / Stichtag", wert: frist });

    return erstelleAbrechnungsMail({
      vorlageId: "vertrag_kommunikation",
      betreff: thema ? `Vertragsinformation: ${thema}` : "Information zu Ihrem CENTRIC-Vertrag",
      preheader: "Es liegt eine neue Information zu Ihrem Vertrag vor.",
      anlass: "Vertrag",
      ueberschrift: thema || "Information zu Ihrem Vertrag",
      absaetze: [
        nachricht || "Zu Ihrem Vertrag mit CENTRIC liegt eine neue Mitteilung vor. Bitte prüfen Sie die zugehörigen Angaben im Kundenbereich.",
        "Bei Rückfragen antworten Sie bitte über die in Ihrem Vertrag genannten Kontaktwege.",
      ],
      infoFelder,
      aktionLabel: "Vertragsunterlagen öffnen",
      hinweis: "Verbindlich sind die in Ihrem Vertrag bzw. im Kundenbereich hinterlegten Unterlagen.",
      daten,
      konfig,
    });
  },

  buchung_bestaetigung: (daten = {}, konfig = emailKonfig()) => {
    const buchungNr = einzeilig(daten.buchungNr, 80);
    const paketName = einzeilig(daten.paketName, 120);
    const startDatum = datumDeutsch(daten.startDatum);
    const laufzeit = einzeilig(daten.laufzeit, 80);
    const betrag = betragText(daten);
    const organisation = einzeilig(daten.organisation ?? daten.betrieb, 120);

    const infoFelder = [];
    if (organisation) infoFelder.push({ label: "Betrieb", wert: organisation });
    if (buchungNr) infoFelder.push({ label: "Buchungsnummer", wert: buchungNr });
    if (paketName) infoFelder.push({ label: "Leistung / Paket", wert: paketName });
    if (startDatum) infoFelder.push({ label: "Beginn", wert: startDatum });
    if (laufzeit) infoFelder.push({ label: "Laufzeit", wert: laufzeit });
    if (betrag) infoFelder.push({ label: "Betrag", wert: betrag });

    return erstelleAbrechnungsMail({
      vorlageId: "buchung_bestaetigung",
      betreff: buchungNr ? `Buchungsbestätigung ${buchungNr}` : "Ihre Buchungsbestätigung von CENTRIC",
      preheader: "Vielen Dank für Ihre Buchung bei CENTRIC.",
      anlass: "Buchung",
      ueberschrift: "Vielen Dank für Ihre Buchung",
      absaetze: [
        "Wir bestätigen hiermit den Eingang Ihrer Buchung. Eine Übersicht der gebuchten Angaben finden Sie nachfolgend sowie jederzeit in Ihrem Kundenbereich.",
        "Alle weiteren Hinweise zum Leistungsbeginn und zu den Unterlagen stehen für Sie in CENTRIC bereit.",
      ],
      infoFelder,
      aktionLabel: "Buchung in CENTRIC ansehen",
      hinweis: "Diese E-Mail dient als Übersicht. Maßgeblich sind die bestätigten Vertragsunterlagen.",
      daten,
      konfig,
    });
  },

  paket_aenderung: (daten = {}, konfig = emailKonfig()) => {
    const vertragNr = einzeilig(daten.vertragNr, 80);
    const altesPaket = einzeilig(daten.altesPaket, 120);
    const neuesPaket = einzeilig(daten.neuesPaket, 120);
    const gueltigAb = datumDeutsch(daten.gueltigAb);
    const betrag = betragText(daten);

    const infoFelder = [];
    if (vertragNr) infoFelder.push({ label: "Vertragsnummer", wert: vertragNr });
    if (altesPaket) infoFelder.push({ label: "Bisheriges Paket", wert: altesPaket });
    if (neuesPaket) infoFelder.push({ label: "Neues Paket", wert: neuesPaket });
    if (gueltigAb) infoFelder.push({ label: "Gültig ab", wert: gueltigAb });
    if (betrag) infoFelder.push({ label: "Neuer Betrag", wert: betrag });

    return erstelleAbrechnungsMail({
      vorlageId: "paket_aenderung",
      betreff: vertragNr ? `Paketänderung zu Vertrag ${vertragNr}` : "Bestätigung Ihrer Paketänderung",
      preheader: "Die Änderung Ihres Pakets wurde hinterlegt.",
      anlass: "Paketänderung",
      ueberschrift: "Ihre Paketänderung wurde vorgemerkt",
      absaetze: [
        "Wir bestätigen die Änderung Ihres Leistungsumfangs gemäß den unten aufgeführten Angaben.",
        "Den vollständigen Umfang und die Abrechnungsdetails finden Sie jederzeit im Kundenbereich von CENTRIC.",
      ],
      infoFelder,
      aktionLabel: "Tarif & Umfang prüfen",
      hinweis: "Etwaige zeitanteilige Anpassungen werden auf der nächsten Abrechnung ausgewiesen.",
      daten,
      konfig,
    });
  },

  rechnung_versand: (daten = {}, konfig = emailKonfig()) => {
    const rechnungNr = einzeilig(daten.rechnungNr, 80);
    const rechnungsDatum = datumDeutsch(daten.rechnungsDatum);
    const faelligAm = datumDeutsch(daten.faelligAm);
    const zeitraum = einzeilig(daten.zeitraum, 80);
    const betrag = betragText(daten);
    const organisation = einzeilig(daten.organisation ?? daten.betrieb, 120);
    const hatXrechnung = daten.hatXrechnung !== false;
    const dateinamen = Array.isArray(daten.anhaenge)
      ? daten.anhaenge
        .map((a) => einzeilig(typeof a === "string" ? a : (a && a.dateiname), 80))
        .filter(Boolean)
        .slice(0, 6)
      : [];

    const infoFelder = [];
    if (organisation) infoFelder.push({ label: "Empfängerbetrieb", wert: organisation });
    if (rechnungNr) infoFelder.push({ label: "Rechnungsnummer", wert: rechnungNr });
    if (zeitraum) infoFelder.push({ label: "Leistungszeitraum", wert: zeitraum });
    if (rechnungsDatum) infoFelder.push({ label: "Rechnungsdatum", wert: rechnungsDatum });
    if (faelligAm) infoFelder.push({ label: "Fällig am", wert: faelligAm });
    if (betrag) infoFelder.push({ label: "Rechnungsbetrag", wert: betrag });
    if (dateinamen.length) infoFelder.push({ label: "Anhänge", wert: dateinamen.join(", ") });

    const anhangAbsatz = hatXrechnung
      ? "Ihre Rechnung finden Sie im Anhang dieser E-Mail als PDF-Datei sowie als maschinenlesbare XRechnung-Datei (XML)."
      : "Ihre Rechnung finden Sie im Anhang dieser E-Mail als PDF-Datei.";

    return erstelleAbrechnungsMail({
      vorlageId: "rechnung_versand",
      betreff: rechnungNr ? `Ihre Rechnung ${rechnungNr}` : "Ihre Rechnung von CENTRIC",
      preheader: rechnungNr
        ? `Rechnung ${rechnungNr} liegt als Anhang bei.`
        : "Ihre Rechnung liegt als Anhang bei.",
      anlass: "Rechnung",
      ueberschrift: rechnungNr ? `Rechnung ${rechnungNr}` : "Ihre neue Rechnung",
      absaetze: [
        anhangAbsatz,
        "Die vollständigen Zahlungs- und Pflichtangaben entnehmen Sie bitte direkt dem beigefügten Rechnungsdokument.",
      ],
      infoFelder,
      aktionLabel: "Rechnungen in CENTRIC öffnen",
      hinweis: "Bitte prüfen Sie die Anhänge auf Vollständigkeit und bewahren Sie die Rechnungsdateien gemäß den gesetzlichen Aufbewahrungspflichten auf.",
      daten,
      konfig,
    });
  },

  zahlungseingang: (daten = {}, konfig = emailKonfig()) => {
    const rechnungNr = einzeilig(daten.rechnungNr, 80);
    const zahlungsDatum = datumDeutsch(daten.zahlungsDatum);
    const betrag = betragText(daten);
    const referenz = einzeilig(daten.referenz, 80);

    const infoFelder = [];
    if (rechnungNr) infoFelder.push({ label: "Rechnungsnummer", wert: rechnungNr });
    if (zahlungsDatum) infoFelder.push({ label: "Zahlungsdatum", wert: zahlungsDatum });
    if (betrag) infoFelder.push({ label: "Eingegangener Betrag", wert: betrag });
    if (referenz) infoFelder.push({ label: "Referenz", wert: referenz });

    return erstelleAbrechnungsMail({
      vorlageId: "zahlungseingang",
      betreff: rechnungNr ? `Zahlungseingang zu Rechnung ${rechnungNr}` : "Bestätigung Ihres Zahlungseingangs",
      preheader: "Vielen Dank — Ihre Zahlung ist bei uns eingegangen.",
      anlass: "Zahlungseingang",
      ueberschrift: "Vielen Dank für Ihre Zahlung",
      absaetze: [
        "Wir bestätigen den Eingang Ihrer Zahlung. Der zugehörige Vorgang wurde in Ihrer Abrechnungsübersicht verbucht.",
        "Eine Kopie Ihrer Rechnung finden Sie weiterhin jederzeit im Kundenbereich.",
      ],
      infoFelder,
      aktionLabel: "Abrechnung ansehen",
      hinweis: "Vielen Dank für Ihr Vertrauen in CENTRIC.",
      daten,
      konfig,
    });
  },

  zahlungserinnerung: (daten = {}, konfig = emailKonfig()) => {
    const rechnungNr = einzeilig(daten.rechnungNr, 80);
    const rechnungsDatum = datumDeutsch(daten.rechnungsDatum);
    const faelligAm = datumDeutsch(daten.faelligAm);
    const betrag = betragText(daten);

    const infoFelder = [];
    if (rechnungNr) infoFelder.push({ label: "Rechnungsnummer", wert: rechnungNr });
    if (rechnungsDatum) infoFelder.push({ label: "Rechnungsdatum", wert: rechnungsDatum });
    if (faelligAm) infoFelder.push({ label: "Ursprünglich fällig", wert: faelligAm });
    if (betrag) infoFelder.push({ label: "Offener Betrag", wert: betrag });

    return erstelleAbrechnungsMail({
      vorlageId: "zahlungserinnerung",
      betreff: rechnungNr ? `Freundliche Zahlungserinnerung — ${rechnungNr}` : "Freundliche Zahlungserinnerung",
      preheader: "Zu einer Rechnung ist noch ein Betrag offen.",
      anlass: "Zahlungserinnerung",
      ueberschrift: "Freundliche Zahlungserinnerung",
      absaetze: [
        "Sicherlich ist Ihnen die unten aufgeführte Rechnung im Arbeitsalltag entgangen. Nach unserem aktuellen Stand ist der Betrag noch offen.",
        "Bitte prüfen Sie die Angabe anhand der Rechnung und gleichen Sie den offenen Betrag aus. Die Zahlungsangaben entnehmen Sie bitte Ihrer ursprünglichen Rechnung.",
      ],
      infoFelder,
      aktionLabel: "Offene Rechnung ansehen",
      hinweis: "Sollte sich Ihre Zahlung mit dieser Erinnerung überschnitten haben, betrachten Sie dieses Schreiben bitte als gegenstandslos.",
      daten,
      konfig,
    });
  },

  mahnung: (daten = {}, konfig = emailKonfig()) => {
    const rechnungNr = einzeilig(daten.rechnungNr, 80);
    const stufe = Number.isInteger(daten.mahnstufe) && daten.mahnstufe >= 1 && daten.mahnstufe <= 3 ? daten.mahnstufe : 1;
    const rechnungsDatum = datumDeutsch(daten.rechnungsDatum);
    const faelligAm = datumDeutsch(daten.faelligAm);
    const neueFrist = datumDeutsch(daten.neueFrist);
    const betrag = betragText(daten);
    const mahngebuehr = betragText(daten, "mahngebuehr", "mahngebuehrCent", "mahngebuehrEuro");

    const infoFelder = [{ label: "Mahnstufe", wert: `${stufe}. Mahnung` }];
    if (rechnungNr) infoFelder.push({ label: "Rechnungsnummer", wert: rechnungNr });
    if (rechnungsDatum) infoFelder.push({ label: "Rechnungsdatum", wert: rechnungsDatum });
    if (faelligAm) infoFelder.push({ label: "Ursprünglich fällig", wert: faelligAm });
    if (neueFrist) infoFelder.push({ label: "Zahlungsfrist", wert: neueFrist });
    if (betrag) infoFelder.push({ label: "Offener Betrag", wert: betrag });
    if (mahngebuehr) infoFelder.push({ label: "Ausgewiesene Gebühr", wert: mahngebuehr });

    return erstelleAbrechnungsMail({
      vorlageId: "mahnung",
      betreff: rechnungNr ? `${stufe}. Mahnung — Rechnung ${rechnungNr}` : `${stufe}. Mahnung zu Ihrer offenen Rechnung`,
      preheader: `Es liegt die ${stufe}. Mahnung zu einer offenen Rechnung vor.`,
      anlass: `${stufe}. Mahnung`,
      ueberschrift: `${stufe}. Mahnung`,
      absaetze: [
        "Trotz unserer bisherigen Hinweise konnten wir zu der unten genannten Rechnung noch keinen Zahlungseingang feststellen.",
        "Bitte gleichen Sie den offenen Betrag unter Angabe der Rechnungsnummer fristgerecht aus. Die gültigen Zahlungsangaben finden Sie auf Ihrer ursprünglichen Rechnung.",
      ],
      infoFelder,
      aktionLabel: "Rechnung & Details öffnen",
      hinweis: "Falls Sie bereits gezahlt haben oder Fragen zur Abrechnung bestehen, informieren Sie uns bitte kurz über die bekannten Kontaktwege.",
      daten,
      konfig,
    });
  },

  kuendigung_vertragsende: (daten = {}, konfig = emailKonfig()) => {
    const vertragNr = einzeilig(daten.vertragNr, 80);
    const eingangDatum = datumDeutsch(daten.eingangDatum);
    const vertragsEnde = datumDeutsch(daten.vertragsEnde);
    const organisation = einzeilig(daten.organisation ?? daten.betrieb, 120);

    const infoFelder = [];
    if (organisation) infoFelder.push({ label: "Betrieb", wert: organisation });
    if (vertragNr) infoFelder.push({ label: "Vertragsnummer", wert: vertragNr });
    if (eingangDatum) infoFelder.push({ label: "Eingang der Kündigung", wert: eingangDatum });
    if (vertragsEnde) infoFelder.push({ label: "Vertragsende", wert: vertragsEnde });

    return erstelleAbrechnungsMail({
      vorlageId: "kuendigung_vertragsende",
      betreff: vertragNr ? `Bestätigung zum Vertragsende — ${vertragNr}` : "Bestätigung Ihrer Kündigung und Ihres Vertragsendes",
      preheader: "Wir bestätigen das Vertragsende Ihres CENTRIC-Vertrags.",
      anlass: "Vertragsende",
      ueberschrift: "Bestätigung des Vertragsendes",
      absaetze: [
        "Wir bestätigen die Beendigung Ihres Vertrags zu dem nachfolgend aufgeführten Termin.",
        "Bitte sichern Sie vor Ablauf des Zugangs alle für Ihren Betrieb erforderlichen Exporte und Unterlagen im Kundenbereich von CENTRIC.",
      ],
      infoFelder,
      aktionLabel: "Exporte im Kundenbereich öffnen",
      hinweis: "Gesetzliche Aufbewahrungsfristen für abgerechnete Dokumente bleiben unberührt. Sollten Sie Fragen zum Übergang haben, helfen wir Ihnen gerne weiter.",
      daten,
      konfig,
    });
  },
});

/**
 * Rendert eine einzelne Abrechnungs- oder Vertrags-Vorlage per Kennung.
 * @param {string} vorlageId
 * @param {Record<string, unknown>} [daten]
 * @param {Record<string, unknown>} [konfig]
 */
export function rendereAbrechnungVorlage(vorlageId, daten = {}, konfig = emailKonfig()) {
  if (!Object.prototype.hasOwnProperty.call(ABRECHNUNG_VORLAGEN, vorlageId)) {
    throw new RangeError("Unbekannte Abrechnungs-Vorlage.");
  }
  return ABRECHNUNG_VORLAGEN[vorlageId](daten, konfig);
}
