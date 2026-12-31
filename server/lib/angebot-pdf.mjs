/* ==========================================================================
   ANGEBOT-PDF — Reiner JS-Generator im CENTRIC Crystal 1.5 Design (§ 28)

   Ohne Fremdbibliothek, abgeleitet aus src/lib/fachlogik.js (bauePDFSeiten /
   rechnungPDF / crystalMarkePdfOps). Helvetica + WinAnsi-Kodierung für Umlaute
   und Eurozeichen. Crystal-Marke: #8f412b (Kachel), #fff4e2 (C-Bogen),
   #ffb066 (Punkt), #302721 (Schrift), #625950 (gedämpft).

   Sicherheit:
   - pdfText() escaped Steuer-, Klammer- und Backslash-Zeichen.
   - `interneNotiz` wird NIEMALS in das Kunden-PDF übernommen!
   - Keine externen Ressourcen, keine Skripte, deterministischer Output.
   ========================================================================== */

export const WINANSI = {
  "€": 0x80,
  "‚": 0x82,
  "„": 0x84,
  "…": 0x85,
  "‰": 0x89,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "•": 0x95,
  "–": 0x96,
  "—": 0x97,
  "−": 0x2d,
};
const PDF_ERSATZ = { "→": "->", "≥": ">=", "≤": "<=", "\r": " ", "\n": " ", "\t": " ", "\u202f": "\u00a0" };

export function pdfText(s) {
  let out = "";
  for (const ch of String(s ?? "").normalize("NFC")) {
    if (PDF_ERSATZ[ch] !== undefined) {
      out += PDF_ERSATZ[ch];
      continue;
    }
    const code = ch.codePointAt(0);
    if (WINANSI[ch] === undefined && (code < 32 || (code >= 127 && code <= 159))) continue;
    const c = WINANSI[ch] !== undefined ? WINANSI[ch] : code;
    if (ch === "(" || ch === ")" || ch === "\\") out += "\\" + ch;
    else if (c < 256) out += String.fromCharCode(c);
    else out += "?";
  }
  return out;
}

function pdfRgb(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return "0 0 0";
  const v = m[1];
  return [0, 2, 4].map((i) => (parseInt(v.slice(i, i + 2), 16) / 255).toFixed(3)).join(" ");
}

function crystalMarkePdfOps(x, y, g) {
  const mm = (v) => (v * 72) / 25.4;
  const H = 297;
  const tx = (u) => mm(x + (u * g) / 100).toFixed(2);
  const ty = (v) => mm(H - (y + (v * g) / 100)).toFixed(2);
  const pt = (u, v) => `${tx(u)} ${ty(v)}`;
  const kreis = (cx, cy, r) => {
    const k = r * 0.55228475;
    return `${pt(cx, cy - r)} m ${pt(cx + k, cy - r)} ${pt(cx + r, cy - k)} ${pt(cx + r, cy)} c `
      + `${pt(cx + r, cy + k)} ${pt(cx + k, cy + r)} ${pt(cx, cy + r)} c `
      + `${pt(cx - k, cy + r)} ${pt(cx - r, cy + k)} ${pt(cx - r, cy)} c `
      + `${pt(cx - r, cy - k)} ${pt(cx - k, cy - r)} ${pt(cx, cy - r)} c f`;
  };
  const sw = mm(g * 0.104).toFixed(2);
  const tile = `${pt(50, 1.5)} m ${pt(9, 1.5)} ${pt(1.5, 9)} ${pt(1.5, 50)} c `
    + `${pt(1.5, 91)} ${pt(9, 98.5)} ${pt(50, 98.5)} c `
    + `${pt(91, 98.5)} ${pt(98.5, 91)} ${pt(98.5, 50)} c `
    + `${pt(98.5, 9)} ${pt(91, 1.5)} ${pt(50, 1.5)} c h f`;
  const arc = `1 J ${sw} w ${pdfRgb("#fff4e2")} RG `
    + `${pt(66.7, 36.6)} m ${pt(60.5, 29.0)} ${pt(46.0, 26.8)} ${pt(36.0, 34.0)} c `
    + `${pt(26.8, 41.0)} ${pt(26.8, 59.0)} ${pt(36.0, 66.0)} c `
    + `${pt(46.0, 73.2)} ${pt(60.5, 71.0)} ${pt(66.7, 63.4)} c S`;
  return `q ${pdfRgb("#8f412b")} rg ${tile} ${arc} ${pdfRgb("#ffb066")} rg ${kreis(69, 50, 5.1)} Q\n`;
}

function bauePDFOps(zeilen, linien, marken = []) {
  const mm = (v) => (v * 72) / 25.4;
  const H = 297;
  let ops = "";
  for (const mk of marken || []) ops += crystalMarkePdfOps(mk.x, mk.y, mk.size);
  for (const l of linien || []) {
    const strich = l.farbe ? `${pdfRgb(l.farbe)} RG` : `${l.grau !== undefined ? l.grau : 0.75} G`;
    ops += `q ${strich} ${l.dicke || 0.4} w ${mm(l.x1).toFixed(2)} ${mm(H - l.y1).toFixed(2)} m ${mm(l.x2).toFixed(2)} ${mm(H - l.y2).toFixed(2)} l S Q\n`;
  }
  for (const z of zeilen || []) {
    const font = z.bold ? "/F2" : "/F1";
    const fuell = z.farbe ? `${pdfRgb(z.farbe)} rg` : `${z.grau !== undefined ? z.grau : 0} g`;
    ops += `BT ${font} ${z.size || 10} Tf ${fuell} ${mm(z.x).toFixed(2)} ${mm(H - z.y).toFixed(2)} Td (${pdfText(z.text)}) Tj ET\n`;
  }
  return ops;
}

function bauePDFSeiten(seiten) {
  const objs = [];
  if (seiten.length === 1) {
    const ops = bauePDFOps(seiten[0].zeilen, seiten[0].linien, seiten[0].marken);
    objs.push(
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>",
      `<< /Length ${ops.length} >>\nstream\n${ops}endstream`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    );
  } else {
    const kids = seiten.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
    objs.push(
      "<< /Type /Catalog /Pages 2 0 R >>",
      `<< /Type /Pages /Kids [${kids}] /Count ${seiten.length} >>`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    );
    seiten.forEach((s, i) => {
      const ops = bauePDFOps(s.zeilen, s.linien, s.marken);
      objs.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
        `<< /Length ${ops.length} >>\nstream\n${ops}endstream`,
      );
    });
  }
  let pdf = "%PDF-1.4\n";
  const offs = [];
  objs.forEach((o, i) => {
    offs.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  offs.forEach((o) => {
    pdf += String(o).padStart(10, "0") + " 00000 n \n";
  });
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}

function pdfUmbruch(text, maxZeichen = 54) {
  const s = String(text ?? "").replace(/[\r\n\t]+/g, " ").trim();
  if (!s) return [""];
  if (s.length <= maxZeichen) return [s];
  const worte = s.split(/\s+/);
  const out = [];
  let zeile = "";
  for (const w of worte) {
    if (!zeile) {
      if (w.length <= maxZeichen) zeile = w;
      else {
        for (let i = 0; i < w.length; i += maxZeichen) out.push(w.slice(i, i + maxZeichen));
      }
    } else if (zeile.length + 1 + w.length <= maxZeichen) {
      zeile += " " + w;
    } else {
      out.push(zeile);
      if (w.length <= maxZeichen) zeile = w;
      else {
        for (let i = 0; i < w.length; i += maxZeichen) out.push(w.slice(i, i + maxZeichen));
        zeile = "";
      }
    }
  }
  if (zeile) out.push(zeile);
  return out.length ? out : [""];
}

function eurPdf(betrag) {
  return `${Number(betrag || 0).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;
}

function datumPdf(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return String(iso || "—");
  const tag = iso.slice(0, 10);
  return `${tag.slice(8, 10)}.${tag.slice(5, 7)}.${tag.slice(0, 4)}`;
}

/**
 * Erzeugt ein mehrseitiges Crystal-1.5-Angebots-PDF als Uint8Array.
 * Interne Notizen (`interneNotiz`) werden absichtlich NICHT gerendert!
 *
 * @param {any} angebot
 * @returns {Uint8Array}
 */
export function angebotPDF(angebot) {
  const a = angebot && typeof angebot === "object" ? angebot : {};
  const b = a.berechnung && typeof a.berechnung === "object" ? a.berechnung : {};
  const k = a.konfiguration && typeof a.konfiguration === "object" ? a.konfiguration : {};

  const SEITE_INHALT_MAX_Y = 262;
  const FUSS_LINIE_Y = 272;
  const FUSS_TEXT_Y = 278;

  const seiten = [];
  let T = [];
  let L = [];
  let M = [{ x: 20, y: 10, size: 7.5 }];
  let y = 24;

  T.push({ x: 29.5, y: 15.2, text: "CENTRIC", size: 9, bold: true, farbe: "#321c16" });
  T.push({ x: 140, y: 15.2, text: "ANGEBOT", size: 11, bold: true, farbe: "#8f412b" });
  L.push({ x1: 20, y1: 19.5, x2: 190, y2: 19.5, farbe: "#8f412b", dicke: 0.9 });

  const tabellenKopf = (titel = "Position") => {
    L.push({ x1: 20, y1: y, x2: 190, y2: y, farbe: "#8f412b", dicke: 0.7 });
    y += 5.5;
    T.push({ x: 20, y, text: titel, size: 8.5, bold: true, farbe: "#625950" });
    T.push({ x: 122, y, text: "Menge", size: 8.5, bold: true, farbe: "#625950" });
    T.push({ x: 144, y, text: "Einzel", size: 8.5, bold: true, farbe: "#625950" });
    T.push({ x: 168, y, text: "Betrag", size: 8.5, bold: true, farbe: "#625950" });
    y += 2.8;
    L.push({ x1: 20, y1: y, x2: 190, y2: y, farbe: "#d7cdc0" });
    y += 6.2;
  };

  const neueSeite = (mitKopf, kopfTitel) => {
    seiten.push({ zeilen: T, linien: L, marken: M });
    T = [];
    L = [];
    M = [{ x: 20, y: 11, size: 6 }];
    y = 24;
    T.push({ x: 28, y: 15.2, text: "CENTRIC", size: 8, bold: true, farbe: "#321c16" });
    T.push({ x: 140, y: 15.2, text: `Angebot ${a.nummer || "Entwurf"}`, size: 8.5, farbe: "#625950" });
    L.push({ x1: 20, y1: 19, x2: 190, y2: 19, farbe: "#8f412b", dicke: 0.6 });
    if (mitKopf) tabellenKopf(kopfTitel);
  };

  const titelZeilen = pdfUmbruch(a.titel || "Individuelles Angebot", 38);
  titelZeilen.forEach((zl, idx) => {
    T.push({ x: 20, y: y + idx * 5.8, text: zl, size: 15, bold: true, farbe: "#302721" });
  });
  y += titelZeilen.length * 5.8 + 1;
  T.push({ x: 20, y, text: `Mandant: ${a.mandantName || a.mandantId || "—"}`, size: 10, bold: true, farbe: "#302721" });
  y += 4.8;
  if (k.ansprechpartner) {
    T.push({ x: 20, y, text: `Ansprechpartner: ${k.ansprechpartner}`, size: 9, farbe: "#625950" });
    y += 4.5;
  }
  T.push({ x: 20, y, text: `Status: ${a.status || "entwurf"} · Version v${a.version || 1}`, size: 9, farbe: "#8f412b" });
  y += 5;

  const metaY = 26;
  T.push({ x: 132, y: metaY, text: `Nummer: ${a.nummer || "—"}`, size: 9, bold: true, farbe: "#302721" });
  T.push({ x: 132, y: metaY + 4.8, text: `Erstellt: ${datumPdf(a.erstelltAm)}`, size: 8.8, farbe: "#625950" });
  T.push({ x: 132, y: metaY + 9.6, text: `Gültig bis: ${datumPdf(a.gueltigBis)}`, size: 8.8, farbe: "#625950" });
  T.push({ x: 132, y: metaY + 14.4, text: `Preisversion: ${k.preisversion || b.preisversion || "—"}`, size: 8.8, farbe: "#625950" });
  T.push({ x: 132, y: metaY + 19.2, text: `Zahlweise: ${k.zahlweise === "jahr" ? "Jährlich (Voraus)" : "Monatlich"}`, size: 8.8, farbe: "#625950" });

  y = Math.max(y + 4, 54);
  L.push({ x1: 20, y1: y, x2: 190, y2: y, farbe: "#e3dbd0" });
  y += 6;

  const kennDaten = [
    k.vertragsdauerMonate ? `Laufzeit: ${k.vertragsdauerMonate} Mon.` : null,
    k.vertragsbeginn ? `Beginn: ${datumPdf(k.vertragsbeginn)}` : null,
    k.kuendigungsfrist ? `Kündigung: ${k.kuendigungsfrist}` : null,
    k.freimonate > 0
      ? (k.freimonateVariante === "laufzeitverlaengerung"
          ? `Freimonate: ${k.freimonate} (Laufzeitverlängerung, ${b.leistungszeitraumMonate ?? ((k.vertragsdauerMonate || 12) + k.freimonate)} Mon.)`
          : `Freimonate: ${k.freimonate} (Preisreduzierung)`)
      : null,
    typeof k.wachstumsschutzTage === "number" ? `Wachstumsschutz: ${k.wachstumsschutzTage} Tage` : null,
  ].filter(Boolean);
  if (kennDaten.length) {
    pdfUmbruch(kennDaten.join(" · "), 95).forEach((zl) => {
      T.push({ x: 20, y, text: zl, size: 8.5, farbe: "#625950" });
      y += 4.5;
    });
    y += 2;
  }

  if (y + 20 > SEITE_INHALT_MAX_Y) neueSeite(true, "Wiederkehrende Position (netto)");
  else tabellenKopf("Wiederkehrende Position (netto)");

  const wiederkehrende = [
    ...(Array.isArray(b.standardPosten) ? b.standardPosten.filter((p) => !p.einmalig) : []),
    ...(Array.isArray(b.sonderPosten) ? b.sonderPosten.filter((p) => !p.einmalig) : []),
  ];
  const einmalige = [
    ...(Array.isArray(b.standardPosten) ? b.standardPosten.filter((p) => p.einmalig) : []),
    ...(Array.isArray(b.sonderPosten) ? b.sonderPosten.filter((p) => p.einmalig) : []),
  ];

  const zeileSchreiben = (p, kopfTitel) => {
    const label = p.text || (p.art === "paket" ? `Branchenpaket ${p.id}` : String(p.art || "Position"));
    const zusatz = p.status && p.status !== "berechnet" ? ` (${p.status})` : "";
    const zeilen = pdfUmbruch(`${label}${zusatz}`, 52);
    const h = zeilen.length === 1 ? 6 : zeilen.length * 4.4 + 1.8;
    if (y + h > SEITE_INHALT_MAX_Y) neueSeite(true, kopfTitel);
    zeilen.forEach((zl, idx) => {
      T.push({ x: 20, y: y + idx * 4.4, text: zl, size: 9.2, farbe: "#302721" });
    });
    const mengeText = p.menge !== undefined ? `${p.menge}${p.einheit ? ` ${p.einheit}` : ""}` : "1";
    T.push({ x: 122, y, text: String(mengeText).slice(0, 14), size: 9, farbe: "#625950" });
    if (typeof p.einzel === "number") T.push({ x: 144, y, text: eurPdf(p.einzel), size: 9, farbe: "#625950" });
    T.push({ x: 168, y, text: eurPdf(p.betrag), size: 9.2, farbe: "#302721" });
    y += h;
  };

  for (const p of wiederkehrende) zeileSchreiben(p, "Wiederkehrende Position (netto)");

  if (einmalige.length > 0) {
    if (y + 20 > SEITE_INHALT_MAX_Y) neueSeite(true, "Einmalige Leistungen (netto)");
    else {
      y += 4;
      tabellenKopf("Einmalige Leistungen (netto)");
    }
    for (const p of einmalige) zeileSchreiben(p, "Einmalige Leistungen (netto)");
  }

  const summenZeilen = [
    ["Zwischensumme netto", eurPdf(b.zwischensumme), false, "#302721"],
    ...(b.rabatt && b.rabatt.betrag > 0
      ? [[`Rabatt (${b.rabatt.art}, ${b.rabatt.prozent} %)`, `−${eurPdf(b.rabatt.betrag)}`, false, "#2a644a"]]
      : []),
    ...(typeof b.einmaligNetto === "number" && b.einmaligNetto > 0
      ? [["Davon einmalig netto", eurPdf(b.einmaligNetto), false, "#625950"]]
      : []),
    [`Umsatzsteuer (${b.umsatzsteuerProzent ?? 19} %)`, eurPdf(b.steuerBetrag), false, "#302721"],
  ];

  const summenHoehe = summenZeilen.length * 5.8 + 30;
  if (y + summenHoehe > SEITE_INHALT_MAX_Y) neueSeite(false, "");

  y += 3;
  L.push({ x1: 112, y1: y, x2: 190, y2: y, farbe: "#d7cdc0" });
  y += 5.5;
  for (const [label, wert, bold, farbe] of summenZeilen) {
    T.push({ x: 112, y, text: label, size: 9.2, bold, farbe });
    T.push({ x: 168, y, text: wert, size: 9.2, bold, farbe });
    y += 5.6;
  }
  L.push({ x1: 112, y1: y - 2.6, x2: 190, y2: y - 2.6, farbe: "#8f412b", dicke: 0.9 });
  y += 2.2;
  T.push({ x: 112, y, text: "Angebotspreis netto", size: 10.5, bold: true, farbe: "#8f412b" });
  T.push({ x: 168, y, text: eurPdf(b.gesamtNetto), size: 10.5, bold: true, farbe: "#8f412b" });
  y += 5.8;
  T.push({ x: 112, y, text: "Gesamtbetrag brutto", size: 9.5, bold: true, farbe: "#302721" });
  T.push({ x: 168, y, text: eurPdf(b.gesamtBrutto), size: 9.5, bold: true, farbe: "#302721" });
  y += 8;

  const kennwerte = [
    typeof b.mrr === "number" ? `MRR: ${eurPdf(b.mrr)}` : null,
    typeof b.arr === "number" ? `ARR: ${eurPdf(b.arr)}` : null,
    typeof b.erstesJahrUmsatzNetto === "number" ? `1. Jahr netto: ${eurPdf(b.erstesJahrUmsatzNetto)}` : null,
    typeof b.gesamtvertragswertNetto === "number" ? `Gesamtvertragswert netto: ${eurPdf(b.gesamtvertragswertNetto)}` : null,
    b.vergleichListenpreis && typeof b.vergleichListenpreis.liste === "number"
      ? `Listenpreis-Vergleich: ${eurPdf(b.vergleichListenpreis.liste)} (Differenz ${eurPdf(b.vergleichListenpreis.differenz)})`
      : null,
  ].filter(Boolean);
  if (kennwerte.length) {
    if (y + kennwerte.length * 4.5 + 8 > SEITE_INHALT_MAX_Y) neueSeite(false, "");
    T.push({ x: 20, y, text: "Kaufmännische Übersicht", size: 9, bold: true, farbe: "#8f412b" });
    y += 5;
    for (const kw of kennwerte) {
      T.push({ x: 20, y, text: kw, size: 8.6, farbe: "#625950" });
      y += 4.5;
    }
    y += 3;
  }

  if (a.notiz) {
    const notizZeilen = pdfUmbruch(a.notiz, 96);
    if (y + notizZeilen.length * 4.4 + 10 > SEITE_INHALT_MAX_Y) neueSeite(false, "");
    T.push({ x: 20, y, text: "Hinweise & Konditionen", size: 9, bold: true, farbe: "#8f412b" });
    y += 5;
    for (const zl of notizZeilen) {
      if (y + 5 > SEITE_INHALT_MAX_Y) neueSeite(false, "");
      T.push({ x: 20, y, text: zl, size: 8.5, farbe: "#302721" });
      y += 4.4;
    }
    y += 3;
  }

  if (y + 12 > SEITE_INHALT_MAX_Y) neueSeite(false, "");
  T.push({
    x: 20,
    y,
    text: "Unverbindliches Angebot in Euro netto zzgl. USt. Keine automatische Buchung, Aktivierung oder Zahlungsauslösung.",
    size: 8,
    farbe: "#625950",
  });

  seiten.push({ zeilen: T, linien: L, marken: M });
  seiten.forEach((s, i) => {
    s.linien.push({ x1: 20, y1: FUSS_LINIE_Y, x2: 190, y2: FUSS_LINIE_Y, farbe: "#d7cdc0" });
    s.zeilen.push({
      x: 20,
      y: FUSS_TEXT_Y,
      text: `CENTRIC · Angebot ${a.nummer || "Entwurf"} · Preisversion ${k.preisversion || b.preisversion || "—"}`,
      size: 7.5,
      farbe: "#625950",
    });
    if (seiten.length > 1) {
      s.zeilen.push({
        x: 170,
        y: FUSS_TEXT_Y,
        text: `Seite ${i + 1} / ${seiten.length}`,
        size: 7.5,
        farbe: "#625950",
      });
    }
  });

  return bauePDFSeiten(seiten);
}
