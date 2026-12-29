/* ==========================================================================
   EMAIL-DESIGN — Marken- und Pflichtangaben-Konfiguration

   Strikt ohne erfundene Gesellschafts-, Register- oder Steuerdaten:
   `betreiberAngabe` und `pflichtAngaben` bleiben `null`, solange sie nicht
   ausdrücklich per Umgebungsvariable gesetzt sind.
   ========================================================================== */

const STEUER_RE = /[\r\n\0]/;
const MAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/;

function sichereBasisUrl(roh, vorgabe) {
  const kandidat = String(roh ?? "").trim();
  if (!kandidat || STEUER_RE.test(kandidat)) return vorgabe;
  try {
    const u = new URL(kandidat);
    if (u.protocol !== "https:" && u.protocol !== "http:") return vorgabe;
    if (u.username || u.password) return vorgabe;
    return u.toString().replace(/\/+$/, "");
  } catch {
    return vorgabe;
  }
}

function sichereMail(roh, vorgabe) {
  const kandidat = String(roh ?? "").trim();
  if (!kandidat || kandidat.length > 254 || STEUER_RE.test(kandidat) || !MAIL_RE.test(kandidat)) {
    return vorgabe;
  }
  return kandidat;
}

function optionalText(roh, maxLen = 400) {
  if (typeof roh !== "string") return null;
  const sauber = roh.replace(/\r\n?/g, "\n").replace(/\0/g, "").trim();
  if (!sauber) return null;
  return sauber.slice(0, maxLen);
}

/**
 * Erzeugt die unveränderliche E-Mail-Konfiguration aus Umgebungsvariablen.
 * @param {Record<string, string | undefined>} [env]
 */
export function emailKonfig(env = process.env) {
  const quelle = env && typeof env === "object" ? env : {};
  const websiteUrl = sichereBasisUrl(quelle.CENTRIC_WEBSITE_URL, "https://centric-dienstplanung.de");
  const appUrl = sichereBasisUrl(quelle.CENTRIC_BASIS, "https://app.centric-dienstplanung.de");
  const kontaktMail = sichereMail(quelle.CENTRIC_KONTAKT_MAIL, "info@centric-dienstplanung.de");
  return Object.freeze({
    marke: "CENTRIC",
    produktName: "CENTRIC Dienstplanung",
    kontaktMail,
    websiteUrl,
    appUrl,
    datenschutzUrl: sichereBasisUrl(quelle.CENTRIC_DATENSCHUTZ_URL, `${websiteUrl}/datenschutz.html`),
    impressumUrl: sichereBasisUrl(quelle.CENTRIC_IMPRESSUM_URL, `${websiteUrl}/impressum.html`),
    kontaktUrl: sichereBasisUrl(quelle.CENTRIC_KONTAKT_URL, `${websiteUrl}/kontakt.html`),
    betreiberAngabe: optionalText(quelle.CENTRIC_EMAIL_BETREIBER_ANGABE, 300),
    pflichtAngaben: optionalText(quelle.CENTRIC_EMAIL_PFLICHTANGABEN, 600),
  });
}
