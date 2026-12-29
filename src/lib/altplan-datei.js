/* ==========================================================================
   ALTPLAN IM BROWSER LESEN (WP-I19, Oberfläche)

   Text oder CSV/TSV → Zellen für POST /api/altplan-vorschau. Alles bleibt im Arbeitsspeicher der Seite: kein Upload einer
   Datei, keine Ablage, kein Protokoll. Grenzen wie am Server (server/funktionen/altplan.mjs); er prüft selbst noch einmal.
   ========================================================================== */
export const ALTPLAN_LESEGRENZEN = Object.freeze({ bytes: 512 * 1024, zeilen: 20100, spalten: 128, zelle: 200 });

/** Bytes einer Textdatei als Text: UTF-8, UTF-16 mit Kennung, sonst Windows-1252. Keine Textdatei (z. B. Excel): null.
 *  @param {ArrayBuffer|Uint8Array} puffer */
export function altplanDekodieren(puffer) {
  const b = puffer instanceof Uint8Array ? puffer : new Uint8Array(puffer);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b.subarray(2));
  if (b.includes(0) || (b[0] === 0x50 && b[1] === 0x4b)) return null;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); }
  catch { return new TextDecoder("windows-1252").decode(b); }
}

/** Trennzeichen: Tabulator (aus einer Tabelle kopiert) vor Semikolon vor Komma. */
function trennerVon(text) {
  const probe = text.slice(0, 20000).split("\n").slice(0, 10).join("\n").replace(/"[^"]*"/g, "");
  return probe.includes("\t") ? "\t" : probe.includes(";") ? ";" : ",";
}

/**
 * Text → Zeilen mit Zellen. Leere Zeilen bleiben stehen, damit die Zeilennummern der Vorschau zur Datei passen.
 * @param {string} text
 * @returns {{ tabelle: string[][] } | { fehler: "leer"|"anfuehrung"|"zu_gross"|"zelle" }}
 */
export function altplanTabelleAusText(text) {
  const t = String(text || "").replace(/^\uFEFF/, "");
  if (!t.trim()) return { fehler: "leer" };
  const trenner = trennerVon(t);
  const zeilen = [];
  let zeile = [], feld = "", inQ = false;
  const feldEnde = () => { zeile.push(feld); feld = ""; };
  const zeilenEnde = () => {
    feldEnde();
    while (zeile.length && !zeile[zeile.length - 1].trim()) zeile.pop();
    zeilen.push(zeile); zeile = [];
  };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inQ) {
      if (c !== '"') feld += c;
      else if (t[i + 1] === '"') { feld += '"'; i++; } else inQ = false;
    } else if (c === '"' && feld === "") inQ = true;
    else if (c === trenner) feldEnde();
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; zeilenEnde(); }
    else feld += c;
  }
  if (inQ) return { fehler: "anfuehrung" };
  if (feld !== "" || zeile.length) zeilenEnde();
  while (zeilen.length && !zeilen[zeilen.length - 1].length) zeilen.pop();
  const g = ALTPLAN_LESEGRENZEN;
  if (zeilen.length > g.zeilen || zeilen.some((z) => z.length > g.spalten)) return { fehler: "zu_gross" };
  if (zeilen.some((z) => z.some((c) => c.length > g.zelle))) return { fehler: "zelle" };
  return { tabelle: zeilen };
}

const TAG = /^\s*(\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.(\d{2}|\d{4})?)\s*$/;

/**
 * Person und Datum einer Fundstelle aus der eigenen Datei — nur zur Anzeige. Es werden ausschließlich die Zellen VOR der
 * ersten Datumsangabe (Person) und die Datumsangabe selbst gezeigt, nie ein Schichtkürzel (es kann eine Abwesenheitsart sein).
 * @param {string[][]} tabelle
 * @param {{ zeile: number, spalte?: number }} stelle  zeile/spalte ab 1, wie in `herkunft` der Antwort
 */
export function altplanStelle(tabelle, stelle) {
  const z = tabelle[stelle.zeile - 1] || [];
  /* Matrix (Spalte je Tag): das Datum steht im Kopf über der Spalte; sonst in der Zeile selbst. */
  const kopf = stelle.spalte ? tabelle.slice(0, 10).find((k) => TAG.test(k[stelle.spalte - 1] || "")) : null;
  const ab = (kopf || z).findIndex((c) => TAG.test(c));
  const person = ab > 0 ? z.slice(0, ab).map((c) => c.trim()).filter(Boolean).join(", ") : "";
  const datum = kopf ? kopf[stelle.spalte - 1].trim() : ab >= 0 ? (z[ab] || "").trim() : "";
  return { person, datum };
}

/**
 * Formatiert eine Quellenangabe (`blatt`, `seite`, `zeile`, `spalte`, `bereich`) lesbar auf Deutsch.
 * @param {{ blatt?: string, seite?: number, zeile?: number, spalte?: number, bereich?: string, label?: string } | null | undefined} quelle
 */
export function altplanQuelleFormatieren(quelle) {
  if (!quelle || typeof quelle !== "object") return "Quelle unbekannt";
  if (typeof quelle.label === "string" && quelle.label.trim()) return quelle.label.trim();
  const teile = [];
  if (typeof quelle.blatt === "string" && quelle.blatt.trim()) {
    const b = quelle.blatt.trim();
    teile.push(/^Blatt\s+/i.test(b) ? b : `Blatt ${b}`);
  }
  if (Number.isInteger(quelle.seite) && quelle.seite > 0) teile.push(`Seite ${quelle.seite}`);
  if (typeof quelle.bereich === "string" && quelle.bereich.trim()) {
    const r = quelle.bereich.trim();
    teile.push(/^Bereich\s+/i.test(r) ? r : `Bereich ${r}`);
  }
  if (Number.isInteger(quelle.zeile) && quelle.zeile > 0) teile.push(`Zeile ${quelle.zeile}`);
  if (Number.isInteger(quelle.spalte) && quelle.spalte > 0) teile.push(`Spalte ${quelle.spalte}`);
  return teile.length ? teile.join(", ") : "Quelle unbekannt";
}

/**
 * Streng geschwärzter Originalausschnitt einer Fundstelle (ALT-07, § 6).
 * Zeigt niemals Roh-Schichtkürzel, unbekannte Kürzel oder Abwesenheitsarten im Klartext.
 * @param {string[][]} tabelle
 * @param {{ zeile?: number, spalte?: number, blatt?: string, seite?: number, bereich?: string }} stelle
 * @param {{ istAbwesenheit?: boolean, istUebersprungen?: boolean, grund?: string }} [opt]
 */
export function altplanMaskierterAusschnitt(tabelle, stelle, opt = {}) {
  const safeStelle = stelle && typeof stelle === "object" ? stelle : {};
  const { person, datum } = Number.isInteger(safeStelle.zeile) && safeStelle.zeile > 0
    ? altplanStelle(Array.isArray(tabelle) ? tabelle : [], safeStelle)
    : { person: "", datum: "" };
  const qLabel = altplanQuelleFormatieren(safeStelle);
  const meta = [person, datum].filter(Boolean).join(" · ");
  const hinweis = opt.istAbwesenheit
    ? "Abwesenheit (Art nicht übernommen)"
    : opt.istUebersprungen
      ? "Eintrag geschwärzt (übersprungen)"
      : "Wert geschwärzt";
  return {
    person,
    datum,
    quelleLabel: qLabel,
    originalText: [qLabel, meta, hinweis].filter(Boolean).join(" · "),
  };
}

/**
 * Berechnet die UTF-8-Bytegröße des JSON-Rumpfs für `POST /api/altplan-vorschau` (Grenze: `ALTPLAN_LESEGRENZEN.bytes`).
 * @param {string[][]} tabelle
 * @param {number | null} [jahr]
 */
export function altplanNutzlastBytes(tabelle, jahr = null) {
  const rumpf = JSON.stringify({ tabelle, ...(jahr ? { jahr } : {}) });
  return new TextEncoder().encode(rumpf).byteLength;
}
