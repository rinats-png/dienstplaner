/* ==========================================================================
   EMAIL-DESIGN — Crystal 1.5 Kern-Layout (HTML + Klartext + CID-Logo)

   Gestaltungsgrundsätze:
   - Crystal 1.5 Palette: #F0ECE5 Hintergrund, #FFFBF5 Karte, #302721 Text,
     #8F412B Akzent, #321C16 Fußzeile, #FFCDAB Fußzeilenlinks.
   - Layouttabellen + Inline-CSS + Outlook-MSO-Kommentare, mobil ab 320 px,
     max-width: 600 px, Fließtext >= 16 px, Button min-height: 44 px.
   - Dark-Mode-sicher (`color-scheme: light dark`, `prefers-color-scheme`).
   - 0 externe Schriften, 0 externe Bilder, 0 Tracker, 0 JavaScript.
   - Strenges HTML-Escaping & URL-Whitelist (`https:`, `http:`, `mailto:`).
   - `interneLoeschNotiz` erscheint ausschließlich bei `typ: "intern"|"betrieb"`.
   - `sicherRendern()` fällt bei jedem Fehler sicher auf Klartext zurück.
   ========================================================================== */

import { emailKonfig } from "./konfig.mjs";
import { LOGO_CID, logoInlineAnhang } from "./logo-cid.mjs";

export const CRYSTAL_EMAIL_FARBEN = Object.freeze({
  hintergrund: "#F0ECE5",
  karte: "#FFFBF5",
  text: "#302721",
  textSekundaer: "#5C4D43",
  rand: "#E2D7CA",
  akzent: "#8F412B",
  akzentText: "#FFFBF5",
  fussBg: "#321C16",
  fussText: "#F2E9DF",
  fussLink: "#FFCDAB",
  infoBg: "#F7F1E9",
  notizBg: "#F6ECE6",
  dunkelHintergrund: "#1C1410",
  dunkelKarte: "#2A1F1A",
  dunkelText: "#F7EFE6",
  dunkelSekundaer: "#D4C5B7",
  dunkelRand: "#46352C",
  dunkelInfoBg: "#352822",
});

const INTERNE_TYPEN = new Set(["intern", "betrieb"]);
const ERLAUBTE_TYPEN = new Set(["extern", "intern", "mitarbeiter", "betrieb"]);
const ERLAUBTE_SCHEMAS = new Set(["https:", "http:", "mailto:"]);

function entferneSteuerzeichen(s, behalteTabLf = true) {
  let aus = "";
  const text = String(s ?? "");
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c === 0x7f || c === 0x2028 || c === 0x2029 || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)) continue;
    if (c < 0x20 && (!behalteTabLf || (c !== 0x09 && c !== 0x0a))) continue;
    aus += text[i];
  }
  return aus;
}

function hatSteuerzeichen(s) {
  const text = String(s ?? "");
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c < 0x20 || c === 0x7f || c === 0x2028 || c === 0x2029 || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)) return true;
  }
  return false;
}

/** Escaped HTML-Sonderzeichen sicher und entfernt NUL/Steuerzeichen. @param {unknown} s */
export function escapeHtml(s) {
  return entferneSteuerzeichen(String(s ?? "").replace(/\r\n?/g, "\n"), true)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Erlaubt ausschließlich `https:`, `http:` und `mailto:` ohne Steuerzeichen.
 * @param {unknown} u
 * @returns {string | null}
 */
export function sichereUrl(u) {
  if (typeof u !== "string") return null;
  const text = u.trim();
  if (!text || text.length > 2048 || hatSteuerzeichen(text) || text.startsWith("//")) return null;
  try {
    const parsed = new URL(text);
    if (!ERLAUBTE_SCHEMAS.has(parsed.protocol)) return null;
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && (parsed.username || parsed.password)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function einzeilig(s, maxLen = 200) {
  return entferneSteuerzeichen(String(s ?? "").replace(/[\r\n\t]+/g, " "), true)
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maxLen);
}

/**
 * Neutrale Anrede ohne erfundene Geschlechtsanrede.
 * @param {{ stil?: "sie" | "du", name?: string, anrede?: string }} [opt]
 */
export function anredeZeile({ stil = "sie", name = "", anrede = "" } = {}) {
  const sauberName = einzeilig(name, 120);
  const sauberAnrede = einzeilig(anrede, 40);
  const nurExplizit = sauberAnrede === "Herr" || sauberAnrede === "Frau" ? sauberAnrede : "";
  if (stil === "du") {
    return sauberName ? `Hallo ${sauberName},` : "Hallo,";
  }
  if (sauberName && nurExplizit) return `Guten Tag ${nurExplizit} ${sauberName},`;
  if (sauberName) return `Guten Tag ${sauberName},`;
  return "Guten Tag,";
}

/**
 * Fällt bei jedem Render-Fehler sicher auf Klartext zurück.
 * @template T
 * @param {() => T} fn
 * @param {string} fallbackText
 * @returns {T | { html: null, text: string, inlineBilder: [] }}
 */
export function sicherRendern(fn, fallbackText) {
  try {
    const ergebnis = fn();
    if (ergebnis && typeof ergebnis === "object" && typeof /** @type {any} */ (ergebnis).text === "string") {
      return ergebnis;
    }
  } catch {
    /* Absichtlich still auf Klartext zurückfallen (kein PII-/Stack-Leak in Mails). */
  }
  return { html: null, text: String(fallbackText ?? ""), inlineBilder: [] };
}

function formatAbsatzHtml(text) {
  return escapeHtml(text).replace(/\n/g, "<br>");
}

function baueInfoFelderHtml(felder) {
  const liste = Array.isArray(felder)
    ? felder.filter((f) => f && typeof f === "object" && einzeilig(f.label, 80))
    : [];
  if (!liste.length) return "";
  const zeilen = liste.map((f) => {
    const label = escapeHtml(einzeilig(f.label, 80));
    const rohWert = f.wert ?? "—";
    const url = f.url ? sichereUrl(f.url) : null;
    const wertHtml = url
      ? `<a class="c-link" href="${escapeHtml(url)}" style="color:${CRYSTAL_EMAIL_FARBEN.akzent};text-decoration:underline;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(String(rohWert))}</a>`
      : formatAbsatzHtml(String(rohWert));
    return `<tr>
      <td class="c-muted" valign="top" style="padding:8px 10px 8px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.45;color:${CRYSTAL_EMAIL_FARBEN.textSekundaer};font-weight:600;width:38%;border-bottom:1px solid ${CRYSTAL_EMAIL_FARBEN.rand};overflow-wrap:anywhere;word-break:break-word;">${label}</td>
      <td class="c-text" valign="top" style="padding:8px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.45;color:${CRYSTAL_EMAIL_FARBEN.text};width:62%;border-bottom:1px solid ${CRYSTAL_EMAIL_FARBEN.rand};overflow-wrap:anywhere;word-break:break-word;">${wertHtml}</td>
    </tr>`;
  }).join("\n");
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="c-info" style="margin:20px 0 0 0;background-color:${CRYSTAL_EMAIL_FARBEN.infoBg};border:1px solid ${CRYSTAL_EMAIL_FARBEN.rand};border-radius:10px;table-layout:fixed;">
    <tr>
      <td style="padding:8px 14px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="table-layout:fixed;width:100%;">
          ${zeilen}
        </table>
      </td>
    </tr>
  </table>`;
}

function baueButtonHtml(aktion) {
  if (!aktion || typeof aktion !== "object") return "";
  const url = sichereUrl(aktion.url);
  const label = einzeilig(aktion.label, 80);
  if (!url || !label) return "";
  const hrefEsc = escapeHtml(url);
  const labelEsc = escapeHtml(label);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 8px 0;max-width:100%;">
    <tr>
      <td align="center" bgcolor="${CRYSTAL_EMAIL_FARBEN.akzent}" style="border-radius:8px;background-color:${CRYSTAL_EMAIL_FARBEN.akzent};">
        <!--[if mso]>
        <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${hrefEsc}" style="height:44px;v-text-anchor:middle;width:240px;" arcsize="18%" strokecolor="${CRYSTAL_EMAIL_FARBEN.akzent}" fillcolor="${CRYSTAL_EMAIL_FARBEN.akzent}">
          <w:anchorlock/>
          <center style="color:${CRYSTAL_EMAIL_FARBEN.akzentText};font-family:Arial,sans-serif;font-size:16px;font-weight:bold;">${labelEsc}</center>
        </v:roundrect>
        <![endif]-->
        <!--[if !mso]><!-- -->
        <a href="${hrefEsc}" style="display:inline-block;min-height:44px;line-height:1.3;padding:11px 20px;max-width:100%;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;font-weight:600;color:${CRYSTAL_EMAIL_FARBEN.akzentText};text-decoration:none;border-radius:8px;background-color:${CRYSTAL_EMAIL_FARBEN.akzent};box-sizing:border-box;white-space:normal;overflow-wrap:anywhere;word-break:break-word;text-align:center;">${labelEsc}</a>
        <!--<![endif]-->
      </td>
    </tr>
  </table>
  <p class="c-muted" style="margin:8px 0 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.45;color:${CRYSTAL_EMAIL_FARBEN.textSekundaer};overflow-wrap:anywhere;word-break:break-all;">Direktlink: <a class="c-link" href="${hrefEsc}" style="color:${CRYSTAL_EMAIL_FARBEN.akzent};text-decoration:underline;overflow-wrap:anywhere;word-break:break-all;">${hrefEsc}</a></p>`;
}

/**
 * Baut eine vollständige Crystal-1.5-E-Mail (HTML + Klartext + Inline-CID-Logo).
 *
 * @param {{
 *   vorlageId?: string,
 *   typ?: "extern" | "intern" | "mitarbeiter" | "betrieb",
 *   preheader?: string,
 *   anlass?: string,
 *   anrede?: string | { stil?: "sie" | "du", name?: string, anrede?: string },
 *   ueberschrift?: string,
 *   absaetze?: string[],
 *   infoFelder?: Array<{ label: string, wert: string | number, url?: string }>,
 *   aktion?: { label: string, url: string } | null,
 *   hinweis?: string,
 *   interneLoeschNotiz?: string,
 *   gruss?: string,
 *   textFooterOhneUrls?: boolean,
 *   konfig?: ReturnType<typeof emailKonfig>,
 *   logo?: { cid: string, contentType: string, dateiname: string, daten: Buffer } | null,
 * }} args
 * @returns {{ html: string, text: string, inlineBilder: Array<{ cid: string, contentType: string, dateiname: string, daten: Buffer }> }}
 */
export function baueEmailLayout({
  vorlageId = "allgemein",
  typ = "extern",
  preheader = "",
  anlass = "",
  anrede = undefined,
  ueberschrift = "",
  absaetze = [],
  infoFelder = [],
  aktion = null,
  hinweis = "",
  interneLoeschNotiz = "",
  gruss = "",
  textFooterOhneUrls = false,
  konfig = emailKonfig(),
  logo = undefined,
} = {}) {
  const normTyp = ERLAUBTE_TYPEN.has(typ) ? typ : "extern";
  const istIntern = INTERNE_TYPEN.has(normTyp);
  const k = konfig && typeof konfig === "object" ? konfig : emailKonfig();
  const sauberPreheader = einzeilig(preheader || ueberschrift || anlass, 180);
  const sauberAnlass = einzeilig(anlass, 80);
  const sauberUeberschrift = einzeilig(ueberschrift, 160);
  const anredeText = typeof anrede === "string"
    ? einzeilig(anrede, 160)
    : (anrede && typeof anrede === "object" ? anredeZeile(anrede) : "");
  const sauberAbsaetze = (Array.isArray(absaetze) ? absaetze : [])
    .map((x) => entferneSteuerzeichen(String(x ?? "").replace(/\r\n?/g, "\n"), true).trim())
    .filter(Boolean);
  const sauberHinweis = entferneSteuerzeichen(String(hinweis ?? "").replace(/\r\n?/g, "\n"), true).trim();
  const sauberNotiz = istIntern
    ? entferneSteuerzeichen(String(interneLoeschNotiz ?? "").replace(/\r\n?/g, "\n"), true).trim()
    : "";
  const sauberGruss = entferneSteuerzeichen(String(gruss ?? "").replace(/\r\n?/g, "\n"), true).trim();
  const sauberVorlage = einzeilig(vorlageId, 80).replace(/[^A-Za-z0-9._-]/g, "-") || "allgemein";

  const logoAnhang = logo === undefined ? logoInlineAnhang() : logo;
  const inlineBilder = logoAnhang ? [logoAnhang] : [];
  const logoCid = logoAnhang ? logoAnhang.cid : LOGO_CID;

  const fontStack = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const f = CRYSTAL_EMAIL_FARBEN;

  const websiteUrl = sichereUrl(k.websiteUrl);
  const datenschutzUrl = sichereUrl(k.datenschutzUrl);
  const impressumUrl = sichereUrl(k.impressumUrl);
  const kontaktUrl = sichereUrl(k.kontaktUrl);
  const mailtoUrl = sichereUrl(`mailto:${k.kontaktMail}`);

  const fussLinksHtml = [
    websiteUrl ? `<a href="${escapeHtml(websiteUrl)}" style="color:${f.fussLink};text-decoration:underline;">Website</a>` : "",
    datenschutzUrl ? `<a href="${escapeHtml(datenschutzUrl)}" style="color:${f.fussLink};text-decoration:underline;">Datenschutz</a>` : "",
    impressumUrl ? `<a href="${escapeHtml(impressumUrl)}" style="color:${f.fussLink};text-decoration:underline;">Impressum</a>` : "",
    kontaktUrl ? `<a href="${escapeHtml(kontaktUrl)}" style="color:${f.fussLink};text-decoration:underline;">Kontakt</a>` : "",
  ].filter(Boolean).join(" &nbsp;·&nbsp; ");

  const logoHtml = logoAnhang
    ? `<td valign="middle" width="58" style="width:58px;padding:0 12px 0 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" valign="middle" bgcolor="${f.karte}" style="background-color:${f.karte};border:1px solid ${f.rand};border-radius:10px;padding:4px;"><img src="cid:${escapeHtml(logoCid)}" width="36" height="36" alt="${escapeHtml(k.marke)}" style="display:block;width:36px;height:36px;border:0;outline:none;text-decoration:none;border-radius:6px;"></td></tr></table></td>`
    : "";

  const absatzHtml = sauberAbsaetze
    .map((p) => `<p class="c-text" style="margin:0 0 16px 0;font-family:${fontStack};font-size:16px;line-height:1.55;color:${f.text};overflow-wrap:anywhere;word-break:break-word;">${formatAbsatzHtml(p)}</p>`)
    .join("\n");

  const notizHtml = sauberNotiz
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="c-info" style="margin:20px 0 0 0;background-color:${f.notizBg};border-left:3px solid ${f.akzent};border-radius:4px;table-layout:fixed;">
        <tr>
          <td class="c-text" style="padding:12px 14px;font-family:${fontStack};font-size:13px;line-height:1.5;color:${f.text};overflow-wrap:anywhere;word-break:break-word;">
            <strong>Interner Löschhinweis:</strong> ${formatAbsatzHtml(sauberNotiz)}
          </td>
        </tr>
      </table>`
    : "";

  const betreiberHtml = k.betreiberAngabe
    ? `<p style="margin:8px 0 0 0;font-family:${fontStack};font-size:12px;line-height:1.5;color:${f.fussText};">${formatAbsatzHtml(k.betreiberAngabe)}</p>`
    : "";
  const pflichtHtml = k.pflichtAngaben
    ? `<p style="margin:6px 0 0 0;font-family:${fontStack};font-size:12px;line-height:1.5;color:${f.fussText};">${formatAbsatzHtml(k.pflichtAngaben)}</p>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="de" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${escapeHtml(sauberUeberschrift || k.produktName)}</title>
  <!--[if mso]>
  <xml>
    <o:OfficeDocumentSettings>
      <o:PixelsPerInch>96</o:PixelsPerInch>
    </o:OfficeDocumentSettings>
  </xml>
  <![endif]-->
  <style>
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    body, table, td { margin: 0; padding: 0; }
    img { border: 0; line-height: 100%; text-decoration: none; -ms-interpolation-mode: bicubic; }
    @media only screen and (max-width: 600px) {
      .c-container { width: 100% !important; max-width: 100% !important; }
      .c-pad { padding: 20px 18px !important; }
      .c-head-pad { padding: 18px 18px 14px 18px !important; }
      .c-foot-pad { padding: 18px 18px !important; }
    }
    @media only screen and (max-width: 360px) {
      .c-outer-pad { padding: 12px 8px !important; }
      .c-pad { padding: 18px 16px !important; }
      .c-head-pad { padding: 16px 16px 12px 16px !important; }
      .c-foot-pad { padding: 16px 16px !important; }
      .c-badge { font-size: 11px !important; max-width: 96px !important; }
    }
    @media (prefers-color-scheme: dark) {
      body, .c-bg { background-color: ${f.dunkelHintergrund} !important; }
      .c-card { background-color: ${f.dunkelKarte} !important; border-color: ${f.dunkelRand} !important; }
      .c-text { color: ${f.dunkelText} !important; }
      .c-muted { color: ${f.dunkelSekundaer} !important; }
      .c-info { background-color: ${f.dunkelInfoBg} !important; border-color: ${f.dunkelRand} !important; }
      .c-link { color: ${f.fussLink} !important; }
    }
    [data-ogsc] .c-link { color: ${f.fussLink} !important; }
  </style>
</head>
<body class="c-bg" data-vorlage="${escapeHtml(sauberVorlage)}" style="margin:0;padding:0;background-color:${f.hintergrund};color:${f.text};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(sauberPreheader)}</div>
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="c-bg" style="background-color:${f.hintergrund};table-layout:fixed;">
    <tr>
      <td align="center" class="c-outer-pad" style="padding:20px 12px;">
        <!--[if mso]>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600"><tr><td>
        <![endif]-->
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="c-container c-card" style="max-width:600px;width:100%;table-layout:fixed;background-color:${f.karte};border:1px solid ${f.rand};border-radius:12px;overflow:hidden;">
          <tr>
            <td class="c-head-pad" style="padding:22px 28px 16px 28px;border-bottom:1px solid ${f.rand};">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="table-layout:fixed;width:100%;">
                <tr>
                  ${logoHtml}
                  <td valign="middle" style="font-family:${fontStack};overflow-wrap:anywhere;word-break:break-word;">
                    <div class="c-text" style="font-size:18px;font-weight:700;letter-spacing:0.06em;line-height:1.15;color:${f.text};">${escapeHtml(k.marke)}</div>
                    <div class="c-muted" style="font-size:12px;line-height:1.3;color:${f.textSekundaer};">${escapeHtml(k.produktName)}</div>
                  </td>
                  ${sauberAnlass ? `<td valign="middle" align="right" class="c-muted c-badge" style="font-family:${fontStack};font-size:12px;font-weight:600;color:${f.akzent};padding-left:8px;width:34%;max-width:116px;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(sauberAnlass)}</td>` : ""}
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="c-pad" style="padding:28px;">
              ${sauberUeberschrift ? `<h1 class="c-text" style="margin:0 0 18px 0;font-family:${fontStack};font-size:22px;font-weight:700;line-height:1.3;color:${f.text};overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(sauberUeberschrift)}</h1>` : ""}
              ${anredeText ? `<p class="c-text" style="margin:0 0 16px 0;font-family:${fontStack};font-size:16px;line-height:1.55;color:${f.text};overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(anredeText)}</p>` : ""}
              ${absatzHtml}
              ${baueInfoFelderHtml(infoFelder)}
              ${baueButtonHtml(aktion)}
              ${sauberHinweis ? `<p class="c-muted" style="margin:20px 0 0 0;font-family:${fontStack};font-size:14px;line-height:1.5;color:${f.textSekundaer};">${formatAbsatzHtml(sauberHinweis)}</p>` : ""}
              ${notizHtml}
              ${sauberGruss ? `<p class="c-text" style="margin:24px 0 0 0;font-family:${fontStack};font-size:16px;line-height:1.55;color:${f.text};">${formatAbsatzHtml(sauberGruss)}</p>` : ""}
            </td>
          </tr>
          <tr>
            <td class="c-foot-pad" bgcolor="${f.fussBg}" style="padding:20px 28px;background-color:${f.fussBg};color:${f.fussText};font-family:${fontStack};font-size:12px;line-height:1.55;">
              <p style="margin:0 0 6px 0;font-weight:600;color:${f.fussText};">${escapeHtml(k.produktName)}${mailtoUrl ? ` · <a href="${escapeHtml(mailtoUrl)}" style="color:${f.fussLink};text-decoration:underline;">${escapeHtml(k.kontaktMail)}</a>` : ""}</p>
              ${fussLinksHtml ? `<p style="margin:0;color:${f.fussText};">${fussLinksHtml}</p>` : ""}
              ${betreiberHtml}
              ${pflichtHtml}
            </td>
          </tr>
        </table>
        <!--[if mso]>
        </td></tr></table>
        <![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textZeilen = [];
  if (sauberUeberschrift) textZeilen.push(sauberUeberschrift, "");
  if (anredeText) textZeilen.push(anredeText, "");
  for (const p of sauberAbsaetze) textZeilen.push(p, "");
  const saubereFelder = Array.isArray(infoFelder)
    ? infoFelder.filter((x) => x && typeof x === "object" && einzeilig(x.label, 80))
    : [];
  if (saubereFelder.length) {
    for (const x of saubereFelder) {
      const url = x.url ? sichereUrl(x.url) : null;
      textZeilen.push(`${einzeilig(x.label, 80)}: ${String(x.wert ?? "—")}${url ? ` (${url})` : ""}`);
    }
    textZeilen.push("");
  }
  const aktionUrl = aktion && typeof aktion === "object" ? sichereUrl(aktion.url) : null;
  const aktionLabel = aktion && typeof aktion === "object" ? einzeilig(aktion.label, 80) : "";
  if (aktionUrl && aktionLabel) {
    textZeilen.push(`${aktionLabel}: ${aktionUrl}`, "");
  }
  if (sauberHinweis) textZeilen.push(sauberHinweis, "");
  if (sauberNotiz) textZeilen.push(`Interner Löschhinweis: ${sauberNotiz}`, "");
  if (sauberGruss) textZeilen.push(sauberGruss, "");
  textZeilen.push("—", `${k.produktName} · ${k.kontaktMail}`);
  const fussTextLinks = textFooterOhneUrls === true
    ? ""
    : [websiteUrl, datenschutzUrl, impressumUrl, kontaktUrl].filter(Boolean).join(" | ");
  if (fussTextLinks) textZeilen.push(fussTextLinks);
  if (k.betreiberAngabe) textZeilen.push(k.betreiberAngabe);
  if (k.pflichtAngaben) textZeilen.push(k.pflichtAngaben);

  return { html, text: textZeilen.join("\n").replace(/\n{3,}/g, "\n\n").trim(), inlineBilder };
}
