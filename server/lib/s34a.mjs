/* ==========================================================================
   § 34a GewO — TÄTIGKEITSBEZOGENE PRÜFUNG DER EINTEILUNG
   (Betreiberentscheidung 12.12.2026, Abschnitt 4)

   Gesperrt wird die konkrete Einteilung zu einer Bewachungsaufgabe ohne
   erforderlichen Nachweis — nie die Personalanlage, Stammdaten oder andere
   Tätigkeiten. Ob eine Dienstart eine Bewachungsaufgabe ist, steht an der
   Dienstart (`s34a`):
     keine      Verwaltung, Schulung und andere nicht bewachende Tätigkeiten
     bewachung  Unterrichtung genügt
     sachkunde  Tätigkeit nach § 34a Abs. 1a Satz 2 GewO
   Fehlt die Angabe, gilt konservativ „bewachung" und die Dienstart als noch
   nicht eingeordnet (Rufbereitschaft ohne Angabe: keine — wie bei allen
   Qualifikationsprüfungen).

   Die Nachweise sind Qualifikationen mit dem Merkmal `s34a`. CENTRIC trifft
   keine eigene Entscheidung: Die Zuverlässigkeit ist allein der Vermerk, dass
   die Behörde sie bestätigt hat; ob ein Nachweis gleichwertig ist oder eine
   Ausnahme greift, stellt der Betrieb fest und nennt die Fundstelle.

   Wirksam nur mit `einstellungen.s34a.aktiv`: neue Sicherheitsbetriebe von
   Anfang an, bestehende erst, wenn die Leitung nach der Bestandsprüfung
   aktiviert. Rein: keine Ablage.
   ========================================================================== */
import { brancheVon, qualifikationenFuer } from "./branchen.mjs";

export const S34A_REGEL = "bewachungNachweis";
export const S34A_ARTEN = Object.freeze({
  keine: "Keine Bewachungsaufgabe (Verwaltung, Schulung u. a.)",
  bewachung: "Bewachungsaufgabe — Unterrichtung genügt",
  sachkunde: "Bewachungsaufgabe mit gesetzlicher Sachkundeprüfung",
});
/** § 34a Abs. 1a Satz 2 GewO — Gedächtnisstütze für die Einordnung; maßgeblich ist der Gesetzestext. */
export const S34A_SACHKUNDE_TAETIGKEITEN = Object.freeze([
  "Kontrollgänge im öffentlichen Verkehrsraum oder in Hausrechtsbereichen mit tatsächlich öffentlichem Verkehr",
  "Schutz vor Ladendieben",
  "Bewachung im Einlassbereich von gastgewerblichen Diskotheken",
  "Leitende Funktion bei der Bewachung von Aufnahmeeinrichtungen und Unterkünften für Geflüchtete",
  "Leitende Funktion bei der Bewachung zugangsgeschützter Großveranstaltungen",
]);
export const S34A_MARKEN = Object.freeze(["zuverlaessigkeit", "unterrichtung", "sachkunde", "gleichUnterrichtung", "gleichSachkunde"]);
/** Bei diesen Nachweisen zählt nur ein Eintrag mit Fundstelle (Art des Nachweises oder der Ausnahme). */
export const S34A_MIT_FUNDSTELLE = Object.freeze(["gleichUnterrichtung", "gleichSachkunde"]);

const liste = (w) => (Array.isArray(w) ? w : []).filter((x) => x && typeof x === "object");

export const s34aAktiv = (m) => !!(m && m.einstellungen && m.einstellungen.s34a && m.einstellungen.s34a.aktiv === true);
/** Ist das eine Branche des Bewachungsgewerbes? */
export const s34aBranche = (branche) => brancheVon(branche).gruppe === "sicherheit";

/** Wie die Dienstart eingeordnet ist; `offen`: niemand hat sie eingeordnet. */
export function s34aEinordnung(da) {
  const w = da && da.s34a;
  if (typeof w === "string" && Object.prototype.hasOwnProperty.call(S34A_ARTEN, w)) return { art: w, offen: false };
  return { art: da && da.form === "ruf" ? "keine" : "bewachung", offen: !(da && da.form === "ruf") };
}

/**
 * Welche Nachweise gelten für die Person?
 * @param {any} m @param {any} p
 * @param {(qualId: string) => boolean} gueltig Gilt die Qualifikation an der Person am Tag der Einteilung?
 */
export function s34aNachweise(m, p, gueltig) {
  const aus = Object.fromEntries(S34A_MARKEN.map((k) => [k, false]));
  if (!p || typeof p !== "object" || typeof gueltig !== "function") return aus;
  for (const q of liste(m && m.qualifikationen)) {
    if (!S34A_MARKEN.includes(q.s34a) || !gueltig(q.id)) continue;
    if (S34A_MIT_FUNDSTELLE.includes(q.s34a)
      && !liste(p.qualNachweise).some((n) => n.qualId === q.id && typeof n.datei === "string" && n.datei.trim().length > 0)) continue;
    aus[q.s34a] = true;
  }
  return aus;
}

/**
 * Was fehlt für diese Einteilung? null: nichts (oder Prüfung nicht wirksam, keine Bewachungsaufgabe).
 * @returns {null | { art: string, offen: boolean, fehlt: string[] }}
 */
export function s34aFehlt(m, p, da, gueltig) {
  if (!s34aAktiv(m)) return null;
  const { art, offen } = s34aEinordnung(da);
  if (art === "keine") return null;
  const n = s34aNachweise(m, p, gueltig);
  const fehlt = [];
  if (!n.zuverlaessigkeit) fehlt.push("Zuverlässigkeit (behördlich bestätigt)");
  if (art === "sachkunde") { if (!n.sachkunde && !n.gleichSachkunde) fehlt.push("Sachkundeprüfung oder gleichwertiger Nachweis"); }
  else if (!n.unterrichtung && !n.sachkunde && !n.gleichUnterrichtung && !n.gleichSachkunde)
    fehlt.push("Unterrichtung, Sachkundeprüfung oder gleichwertiger Nachweis");
  return fehlt.length ? { art, offen, fehlt } : null;
}

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-zäöüß0-9]/g, "");
/** Vorhandene Qualifikationen, die am Namen eindeutig erkennbar sind (Bestandsbetriebe). */
function markeAmNamen(q) {
  const n = norm(q.name);
  if (n.startsWith("zuverlässigkeitgeprüft")) return "zuverlaessigkeit";
  if (!n.includes("34a")) return null;
  if (n.includes("gleichwertig") || n.includes("ausnahme")) return null;
  if (n.includes("unterrichtung")) return "unterrichtung";
  if (n.includes("sachkunde")) return "sachkunde";
  return null;
}

const S34A_FARBEN = Object.freeze({
  zuverlaessigkeit: "#2C6B63",
  unterrichtung: "#2C5A8A",
  sachkunde: "#1D4ED8",
  gleichUnterrichtung: "#5B4A87",
  gleichSachkunde: "#7C3AED",
});

/** Nur die Nachweisarten anlegen (ohne Aktivierung): vorhandene am Namen erkennen, fehlende aus dem Katalog ergänzen. */
export function s34aArten(m) {
  const basis = m && typeof m === "object" ? m : {};
  const quals = liste(basis.qualifikationen).map((q) => ({ ...q }));
  const hat = new Set(quals.map((q) => q.s34a).filter(Boolean));
  for (const q of quals) {
    const k = !q.s34a && markeAmNamen(q);
    if (k && !hat.has(k)) { q.s34a = k; hat.add(k); }
  }
  const ids = new Set(quals.map((q) => String(q.id)));
  let n = 1;
  for (const vorlage of qualifikationenFuer("sicherheit")) {
    if (!vorlage.s34a || hat.has(vorlage.s34a)) continue;
    while (ids.has(`q${n}`)) n++;
    ids.add(`q${n}`);
    quals.push({ ...vorlage, id: `q${n}`, farbe: vorlage.farbe || S34A_FARBEN[vorlage.s34a] || "#4B5563" });
  }
  return { ...basis, qualifikationen: quals };
}

/**
 * Richtet die Prüfung am Betrieb ein: Nachweisarten (s34aArten) und `einstellungen.s34a`. Eine pauschale Sperre
 * (`harteSperre`) an diesen Qualifikationen entfällt — sie träfe auch Verwaltung und andere nicht bewachende
 * Tätigkeiten. Ohne Änderung an Dienstarten, Personen oder Plänen; wiederholbar.
 * @param {any} m @param {{ seit?: string|null, von?: any }} [angaben]
 */
export function s34aEinrichten(m, { seit = null, von = null } = {}) {
  const mit = s34aArten(m);
  const quals = mit.qualifikationen.map((q) => (q.s34a && q.harteSperre ? { ...q, harteSperre: false } : q));
  const alt = m && typeof m === "object" && m.einstellungen ? m.einstellungen : {};
  return { ...mit, qualifikationen: quals,
    einstellungen: { ...alt, s34a: alt.s34a && alt.s34a.aktiv === true ? alt.s34a : { aktiv: true, seit, von } } };
}
