/* ==========================================================================
   TESTRECHNUNG & RECHNUNGS-HTML (W63-ZAHLUNG-RECHNUNG)

   Reine, XSS-sichere HTML- und Summenberechnung für Rechnungen & Testrechnungen.
   - Keine externen Abhängigkeiten, kein Netz, keine PSP-Aufrufe.
   - Klinik enthält Pflege ohne Doppelberechnung (0,00 €).
   - Kompatibel mit Rabatt-/Freimonat-Ergebnissen aus server/funktionen/rabatte.mjs.
   - Prominentes Banner „TESTRECHNUNG — KEINE ZAHLUNGSFORDERUNG“ bei istTestrechnung.
   ========================================================================== */

import { CRYSTAL_DRUCK_CSP_STRENG, CRYSTAL_DRUCK_FONT, crystalLogoImg } from "./crystal-druckmarke.mjs";
import { kanonischesPaket } from "./paketstand.mjs";
import { rechnungsSteuerkennungAuswaehlen } from "./steuerkennungen.mjs";

const EURO_DE = new Intl.NumberFormat("de-DE", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const STATUS_LABEL = Object.freeze({
  entwurf: "Entwurf",
  offen: "Offen",
  bezahlt: "Bezahlt",
  ueberfaellig: "Überfällig",
  ruecklastschrift: "Rücklastschrift",
  storniert: "Storniert",
});

const ANBIETER_LABEL = Object.freeze({
  rechnung: "Rechnung (manuelle Überweisung / SEPA)",
  testausgang: "Testausgang (isolierte QA-Umgebung)",
});

const MAHNSTATUS_LABEL = Object.freeze({
  keine: "Kein Mahnstatus",
  hinweis_entwurf: "Hinweis (Entwurf — nicht versendet)",
  mahnung_1_entwurf: "1. Mahnung (Entwurf — nicht versendet)",
  mahnung_2_entwurf: "2. Mahnung (Entwurf — nicht versendet)",
  geklaert: "Geklärt",
});

const labelVon = (map, key, fallback = key) => (typeof key === "string" && Object.hasOwn(map, key) ? map[key] : fallback);

// eslint-disable-next-line no-control-regex
const XML10_VERBOTEN_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Strenges HTML-/XML-1.0-Escaping gegen XSS, Steuerzeichen und ungepaarte Surrogate in sämtlichen Feldern. */
export function htmlEscape(wert) {
  return String(wert ?? "")
    .replace(XML10_VERBOTEN_RE, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function euroZuCent(euro) {
  if (typeof euro !== "number" || !Number.isFinite(euro) || euro <= 0) return 0;
  const abs = Number(Math.abs(euro).toPrecision(15));
  return Math.floor(abs * 100 + 0.5 + 1e-12);
}

function centZuEuro(cent) {
  return Math.round(cent) / 100;
}

export function euroFormat(euro) {
  const wert = typeof euro === "number" && Number.isFinite(euro) ? euro : 0;
  return EURO_DE.format(wert);
}

const DOPPEL_HINWEIS = "Doppelte Paketposition — 0,00 € (keine Doppelberechnung)";
const istDoppelHinweis = (p) => Array.isArray(p.hinweise) && p.hinweise.includes(DOPPEL_HINWEIS);

/**
 * Normalisiert Rechnungspositionen inkl. Regel „Klinik enthält Pflege — 0,00 €“
 * und Alias-Deduplizierung (verhindert Doppelberechnung). Verändert Eingaben niemals.
 */
export function testrechnungPositionenNormalisieren(positionen) {
  const liste = Array.isArray(positionen) ? positionen : [];
  const kanonVon = (id) => (typeof id === "string" && id.trim() !== "" ? kanonischesPaket(id.trim()) : null);
  const istKlinik = (id) => kanonVon(id) === "klinik";
  const istPflege = (id) => kanonVon(id) === "pflege";
  const hatKlinik = liste.some((p) => p && istKlinik(p.paketId));
  /** @type {Set<string>} */
  const hatInklusiv = new Set();
  for (const p of liste) {
    // Bereits von dieser Funktion genullte Dubletten (DOPPEL_HINWEIS) dürfen
    // die erste regulär berechnete Position bei erneuter Normalisierung nicht nullen (Idempotenz).
    if (!p || p.inklusiv !== true || istDoppelHinweis(p)) continue;
    const k = kanonVon(p.paketId);
    if (k) hatInklusiv.add(k);
  }
  /** @type {Set<string>} */
  const gesehenePakete = new Set();
  let hatPflege = false;

  const aus = liste.map((p) => {
    const zeile = {
      text: typeof (p && p.text) === "string" ? p.text : "",
      art: typeof (p && p.art) === "string" ? p.art : "sonstige",
      menge: typeof (p && p.menge) === "string" || typeof (p && p.menge) === "number" ? String(p.menge) : "1",
      ...(p && p.paketId ? { paketId: p.paketId } : {}),
      ...(p && p.inklusiv === true ? { inklusiv: true } : {}),
      betragEuro: centZuEuro(euroZuCent(Number(p && (p.endbetragEuro ?? p.betragEuro)))),
      ...(p && Array.isArray(p.hinweise) && p.hinweise.length ? { hinweise: [...p.hinweise] } : {}),
    };
    if (istPflege(zeile.paketId)) {
      hatPflege = true;
      if (hatKlinik && zeile.betragEuro > 0) {
        zeile.betragEuro = 0;
        zeile.inklusiv = true;
        zeile.text = zeile.text || "Branchenpaket Pflege";
        zeile.hinweise = [...(zeile.hinweise || []), "Klinik enthält Pflege — 0,00 € (keine Doppelberechnung)"];
      } else if (hatKlinik && zeile.betragEuro === 0) {
        zeile.inklusiv = true;
        if (!zeile.hinweise || !zeile.hinweise.some((h) => /klinik/i.test(h))) {
          zeile.hinweise = [...(zeile.hinweise || []), "Klinik enthält Pflege — 0,00 €"];
        }
      }
    }
    const kanon = kanonVon(zeile.paketId);
    if (kanon) {
      if (zeile.betragEuro > 0 && (hatInklusiv.has(kanon) || gesehenePakete.has(kanon))) {
        zeile.betragEuro = 0;
        zeile.inklusiv = true;
        zeile.hinweise = [...(zeile.hinweise || []), DOPPEL_HINWEIS];
      }
      gesehenePakete.add(kanon);
    }
    return zeile;
  });

  if (hatKlinik && !hatPflege) {
    aus.push({
      text: "Branchenpaket Pflege (enthalten in Klinik)",
      art: "paket",
      menge: "1",
      paketId: "pflege",
      inklusiv: true,
      betragEuro: 0,
      hinweise: ["Klinik enthält Pflege — 0,00 €"],
    });
  }
  return aus;
}

/**
 * Berechnet Zwischensumme, Rabatt, Netto, USt (Standard 19 %, konfigurierbar) und Brutto Cent-sicher.
 * Kompatibel mit `rabatteAufPostenAnwenden`-Ausgaben (`rabattBetragEuro`, `rabattText`).
 */
export function testrechnungSummenBerechnen(rechnung) {
  const r = rechnung && typeof rechnung === "object" ? rechnung : {};
  const positionen = testrechnungPositionenNormalisieren(r.positionen);
  const zwischensummeCent = positionen.reduce((s, p) => s + euroZuCent(p.betragEuro), 0);
  const rabattCent = Math.min(zwischensummeCent, euroZuCent(Number(r.rabattBetragEuro || 0)));
  const nettoCent = Math.max(0, zwischensummeCent - rabattCent);
  let rohSteuer = 19;
  if (r.betreiber && typeof r.betreiber === "object" && r.betreiber.kleinunternehmer === true) {
    rohSteuer = 0;
  } else {
    for (const kandidat of [r.steuersatz, r.ustSatz]) {
      if (kandidat === undefined || kandidat === null) continue;
      if (typeof kandidat === "number" && Number.isFinite(kandidat)) {
        rohSteuer = kandidat;
        break;
      }
      if (typeof kandidat === "string") {
        const sauber = kandidat.trim().replace(",", ".");
        const geparst = sauber === "" ? Number.NaN : Number(sauber);
        if (Number.isFinite(geparst)) {
          rohSteuer = geparst;
          break;
        }
      }
    }
  }
  const steuersatz = Math.max(0, Math.min(100, Math.round(rohSteuer * 100) / 100));
  const satzHundertstel = Math.round(steuersatz * 100);
  const steuerCent = Number.isSafeInteger(nettoCent)
    ? Number((BigInt(nettoCent) * BigInt(satzHundertstel) + 5000n) / 10000n)
    : Math.round((nettoCent * steuersatz) / 100);
  const bruttoCent = nettoCent + steuerCent;

  return {
    positionen,
    zwischensummeEuro: centZuEuro(zwischensummeCent),
    rabattBetragEuro: centZuEuro(rabattCent),
    nettoEuro: centZuEuro(nettoCent),
    steuersatz,
    steuerEuro: centZuEuro(steuerCent),
    bruttoEuro: centZuEuro(bruttoCent),
  };
}

/**
 * Erzeugt ein eigenständiges, druckbares und vollständig XSS-escaped HTML-Dokument
 * für eine Rechnung oder Testrechnung.
 * @param {Record<string, any>} rechnung
 * @param {{ nurBestaetigt?: boolean }} [opt]
 */
export function testrechnungHtmlErzeugen(rechnung, opt = {}) {
  const r = rechnung && typeof rechnung === "object" ? rechnung : {};
  const o = opt && typeof opt === "object" ? opt : {};
  const summen = testrechnungSummenBerechnen(r);
  const istTest = r.istTestrechnung === true;
  const nr = htmlEscape(r.rechnungsNummer || r.id || "ENTWURF");
  const mandant = htmlEscape(r.mandantName || r.mandantId || "—");
  const anschrift = r.mandantAnschrift ? `<div class="anschrift">${htmlEscape(r.mandantAnschrift).replaceAll("\n", "<br>")}</div>` : "";
  const bt = r.betreiber && typeof r.betreiber === "object" ? r.betreiber : null;
  const kleinunternehmer = bt && bt.kleinunternehmer === true;
  const betreiberName = bt && bt.firma
    ? `${bt.firma}${bt.rechtsform ? ` ${bt.rechtsform}` : ""}`
    : (r.betreiberFirma || "CENTRIC Dienstplanung (Platzhalter)");
  const betreiberFirma = htmlEscape(betreiberName);
  const betreiberAnschriftHtml = bt && bt.anschrift
    ? `<div class="meta">${htmlEscape(bt.anschrift).replaceAll("\n", "<br>")}</div>`
    : "";
  const steuerAuswahl = bt
    ? rechnungsSteuerkennungAuswaehlen(r, {
      nurBestaetigt: !istTest && o.nurBestaetigt !== false,
    })
    : null;
  const betreiberZusatzTeile = bt ? [
    bt.geschaeftsfuehrung ? `Geschäftsführung: ${bt.geschaeftsfuehrung}` : "",
    bt.registergericht || bt.registernummer ? `Register: ${[bt.registergericht, bt.registernummer].filter(Boolean).join(" ")}` : "",
    steuerAuswahl && steuerAuswahl.ok && steuerAuswahl.art === "ustId" ? `USt-IdNr.: ${steuerAuswahl.wert}` : "",
    steuerAuswahl && steuerAuswahl.ok && steuerAuswahl.art === "steuernummer" ? `Steuernummer: ${steuerAuswahl.wert}` : "",
    bt.email ? `E-Mail: ${bt.email}` : "",
    bt.telefon ? `Tel.: ${bt.telefon}` : "",
  ].filter(Boolean) : [];
  const betreiberZusatzHtml = betreiberZusatzTeile.length
    ? `<div class="meta">${betreiberZusatzTeile.map((x) => htmlEscape(x)).join(" · ")}</div>`
    : "";
  const bankTeile = bt ? [
    bt.bankname ? `Bank: ${bt.bankname}` : "",
    bt.iban ? `IBAN: ${bt.iban}` : "",
    bt.bic ? `BIC: ${bt.bic}` : "",
    bt.glaeubigerId ? `Gläubiger-ID: ${bt.glaeubigerId}` : "",
  ].filter(Boolean) : [];
  const bankHtml = bankTeile.length
    ? `<p class="fuss">${bankTeile.map((x) => htmlEscape(x)).join(" · ")}</p>`
    : "";
  const kulanzHinweis = bt && Number.isInteger(bt.kulanzTage)
    ? ` (Zahlungsziel ${bt.zahlungsziel ?? 14} Tage, Kulanz ${bt.kulanzTage} Tage)`
    : "";
  const monat = htmlEscape(r.abrechnungsMonat || "—");
  const datum = htmlEscape(r.datum || "—");
  const faellig = htmlEscape(r.faelligAm || "—");
  const statusKey = typeof r.status === "string" ? r.status : "entwurf";
  const statusText = htmlEscape(labelVon(STATUS_LABEL, statusKey, statusKey));
  const anbieterKey = typeof r.anbieter === "string" ? r.anbieter : "rechnung";
  const anbieterText = htmlEscape(labelVon(ANBIETER_LABEL, anbieterKey, anbieterKey));
  const referenz = r.zahlungsreferenz ? htmlEscape(r.zahlungsreferenz) : "—";
  const rabattHinweis = r.rabattText ? ` (${htmlEscape(String(r.rabattText).replaceAll(" %", "\u00a0%"))})` : "";

  const rl = r.letzteRuecklastschrift && typeof r.letzteRuecklastschrift === "object"
    ? r.letzteRuecklastschrift
    : null;

  const rlBlock = rl
    ? `<section class="warnbox" role="alert">
        <h2>Rücklastschrift erfasst</h2>
        <p><strong>Datum:</strong> ${htmlEscape(rl.datum || "—")} · <strong>Grundcode:</strong> ${htmlEscape(rl.grundcode || "sonstige")} · <strong>Mahnstatus:</strong> ${htmlEscape(labelVon(MAHNSTATUS_LABEL, r.mahnstatus || rl.mahnstatus, r.mahnstatus || rl.mahnstatus || "keine"))}</p>
        ${rl.hinweis ? `<p>${htmlEscape(rl.hinweis)}</p>` : ""}
      </section>`
    : "";

  const testBanner = istTest
    ? `<div class="testbanner" role="banner">TESTRECHNUNG — KEINE ZAHLUNGSFORDERUNG</div>`
    : "";

  const zeilenHtml = summen.positionen.length
    ? summen.positionen.map((p) => {
      const hinweisHtml = p.hinweise && p.hinweise.length
        ? `<div class="pos-hinweis">${p.hinweise.map((h) => htmlEscape(h)).join(" · ")}</div>`
        : "";
      const inklusivTag = p.inklusiv ? ` <span class="badge">inklusive</span>` : "";
      return `<tr>
          <td><div class="pos-titel">${htmlEscape(p.text || "Position")}${inklusivTag}</div>${hinweisHtml}</td>
          <td class="num">${htmlEscape(p.menge)}</td>
          <td class="num">${htmlEscape(euroFormat(p.betragEuro))}</td>
        </tr>`;
    }).join("\n")
    : `<tr><td colspan="3" class="leer">Keine Positionen hinterlegt.</td></tr>`;

  const rabattZeile = summen.rabattBetragEuro > 0
    ? `<tr><th>Rabatt / Freimonate${rabattHinweis}</th><td class="num">−${htmlEscape(euroFormat(summen.rabattBetragEuro))}</td></tr>`
    : "";

  const steuerHinweis = r.steuerHinweis
    ? `<p class="fuss">${htmlEscape(r.steuerHinweis)}</p>`
    : kleinunternehmer
      ? `<p class="fuss">Hinweis: Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung).</p>`
      : summen.steuersatz === 0
        ? `<p class="fuss">Hinweis: 0 % USt — Grund der Steuerbefreiung bzw. Steuerschuldumkehr prüfen (§ 14 Abs. 4 Nr. 8 / § 14a UStG).</p>`
        : `<p class="fuss">Hinweis: Regelbesteuerung — Preise netto zzgl. ${htmlEscape(String(summen.steuersatz).replace(".", ","))} % gesetzlicher Umsatzsteuer.</p>`;

  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="${CRYSTAL_DRUCK_CSP_STRENG}">
  <title>${istTest ? "Testrechnung" : "Rechnung"} ${nr}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: ${CRYSTAL_DRUCK_FONT}; color: #302721; background: #f0ece5; margin: 0; padding: 24px; line-height: 1.45; }
    .blatt { max-width: 820px; margin: 0 auto; background: #fffbf5; border: 1px solid #d7cdc0; border-radius: 16px; padding: 32px; overflow-wrap: anywhere; }
    .testbanner { border: 2px solid #69580d; background: #fff1cd; color: #69580d; font-weight: 700; text-align: center; padding: 12px 16px; border-radius: 10px; margin-bottom: 20px; letter-spacing: 0.04em; }
    .warnbox { border: 1px solid #a6204b; background: #ffeaec; color: #a6204b; padding: 12px 16px; border-radius: 10px; margin: 18px 0; }
    .warnbox h2 { margin: 0 0 6px; font-size: 15px; }
    .warnbox p { margin: 4px 0; font-size: 13px; }
    .marke { margin-bottom: 10px; }
    .kopf { display: flex; justify-content: space-between; gap: 20px; flex-wrap: wrap; border-bottom: 2px solid #8f412b; padding-bottom: 18px; margin-bottom: 20px; }
    h1 { margin: 0 0 4px; font-size: 24px; color: #302721; }
    .meta { font-size: 13px; color: #625950; }
    .empfaenger { margin-bottom: 18px; }
    .anschrift { font-size: 13px; color: #625950; margin-top: 4px; }
    .tabelle-rahmen { width: 100%; overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th, td { padding: 10px 8px; border-bottom: 1px solid #e3dbd0; text-align: left; vertical-align: top; font-size: 14px; }
    th { font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #625950; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pos-titel { font-weight: 600; }
    .pos-hinweis { font-size: 12px; color: #625950; margin-top: 2px; }
    .badge { display: inline-block; font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: 99px; border: 1px solid #d7cdc0; background: #f5f1e9; color: #625950; margin-left: 6px; }
    .summen { max-width: 380px; margin: 20px 0 0 auto; }
    .summen th { text-transform: none; letter-spacing: 0; font-size: 14px; color: #302721; font-weight: 500; }
    .summen .brutto th, .summen .brutto td { font-weight: 700; font-size: 16px; border-top: 2px solid #8f412b; border-bottom: none; color: #302721; }
    .leer { color: #625950; font-style: italic; }
    .fuss { margin-top: 24px; padding-top: 14px; border-top: 1px solid #e3dbd0; font-size: 12px; color: #625950; }
    @media (max-width: 560px) {
      body { padding: 12px; }
      .blatt { padding: 18px 14px; }
      h1 { font-size: 20px; }
      th, td { padding: 8px 4px; font-size: 13px; }
      th { overflow-wrap: normal; word-break: keep-all; }
      th.num-betrag { white-space: normal; }
      .badge { margin-left: 0; margin-top: 3px; }
      .summen { max-width: none; }
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .blatt { border: none; border-radius: 0; padding: 0; max-width: none; background: #ffffff; }
    }
  </style>
</head>
<body>
  <main class="blatt">
    ${testBanner}
    <header class="kopf">
      <div>
        <div class="marke">${crystalLogoImg(26)}</div>
        <h1>${istTest ? "Testrechnung" : "Rechnung"} ${nr}</h1>
        <div class="meta">Aussteller: ${betreiberFirma}</div>
        ${betreiberAnschriftHtml}
        ${betreiberZusatzHtml}
        <div class="meta">Zahlungsweg: ${anbieterText}</div>
      </div>
      <div class="meta">
        <div><strong>Status:</strong> ${statusText}</div>
        <div><strong>Abrechnungsmonat:</strong> ${monat}</div>
        <div><strong>Rechnungsdatum:</strong> ${datum}</div>
        <div><strong>Fällig am:</strong> ${faellig}</div>
        <div><strong>Referenz:</strong> ${referenz}</div>
      </div>
    </header>
    <section class="empfaenger">
      <div class="meta">Rechnungsempfänger</div>
      <strong>${mandant}</strong>
      ${anschrift}
    </section>
    ${rlBlock}
    <section>
      <div class="tabelle-rahmen">
      <table>
        <thead>
          <tr><th>Position</th><th class="num">Menge</th><th class="num num-betrag">Betrag (netto)</th></tr>
        </thead>
        <tbody>
          ${zeilenHtml}
        </tbody>
      </table>
      </div>
      <table class="summen">
        <tbody>
          <tr><th>Zwischensumme (netto)</th><td class="num">${htmlEscape(euroFormat(summen.zwischensummeEuro))}</td></tr>
          ${rabattZeile}
          <tr><th>Nettobetrag</th><td class="num">${htmlEscape(euroFormat(summen.nettoEuro))}</td></tr>
          <tr><th>USt. (${htmlEscape(String(summen.steuersatz).replace(".", ","))} %)</th><td class="num">${htmlEscape(euroFormat(summen.steuerEuro))}</td></tr>
          <tr class="brutto"><th>Bruttobetrag</th><td class="num">${htmlEscape(euroFormat(summen.bruttoEuro))}</td></tr>
        </tbody>
      </table>
    </section>
    ${steuerHinweis}
    ${bankHtml}
    <p class="fuss">Es wurde kein externer Zahlungsdienstleister aufgerufen. ${istTest ? "Dieses Dokument ist eine unverbindliche Testrechnung ohne Zahlungsforderung." : `Bitte überweisen Sie unter Angabe der Rechnungsnummer${htmlEscape(kulanzHinweis)}.`}</p>
  </main>
</body>
</html>`;
}
