/* ==========================================================================
   ENTWURFSREGEL DER MITTEILUNGEN — ist diese Mitteilung ein Hinweis auf einen Entwurf?

   Aus zustellregeln.mjs herausgelöst (dort weiter exportiert): Die Sicht (sicht.mjs) braucht nur diese Regel, nicht die
   Zustellregeln. So erreicht der Importbaum von Planer und Übernahme (über rechte.mjs und sicht.mjs) keine Kanalfelder der
   Person (`zustellung`), die keine Planungsregel liest (Leitplanke T0, pruefungen/intelligence-planer-uebernahme.test.js).
   Rein, ohne Netz, Ablage oder Zustellung.
   ========================================================================== */
import { istEntwurfstag, laufenderTag } from "./planfreigabe.mjs";
import { ENTWURFSMODELL_AN, betriebMarkiert } from "./entwurfsmodell.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Rollen, für die die Entwurfsregel nicht gilt: Planung, Leitung, Kunde.
    Schichtverantwortung und Betriebsrat sehen Entwürfe in der Anwendung zwar
    auch (sicht.mjs), stehen hier aber bewusst nicht: Für sie ist die Regel
    strenger als nötig — harmlos, sie öffnen den Entwurf in der Anwendung
    (Nachtrag Opus-Review B6). */
const SIEHT_ENTWUERFE = ["planer", "leitung", "kunde"];
const TAG_FORM = /^\d{4}-\d{2}-\d{2}$/;

/** P18 Nr. 4: Arten einer Planmitteilung (zusätzlich jede Mitteilung mit Ziel „plan“). */
export const PLAN_MITTEILUNG_ARTEN = Object.freeze(["planGeaendert", "planVorlaeufig", "planBestaetigen", "planFreigegeben"]);
const MONAT_FORM = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Eindeutiger Veröffentlichungsbezug: Quelle Veröffentlichung oder Sofortänderung mit Monat und ganzzahliger Version, die im
    Betrieb für diesen Monat tatsächlich veröffentlicht ist (nicht über der heutigen Version). */
function veroeffentlichungsBezug(m, n) {
  const q = istObjekt(n.quelle) ? n.quelle : null;
  if (!q || !["veroeffentlichung", "sofortaenderung"].includes(q.art) || typeof q.ym !== "string" || !MONAT_FORM.test(q.ym)
    || !Number.isInteger(q.version) || q.version < 1) return false;
  const v = istObjekt(m && m.veroeffentlichung) ? m.veroeffentlichung[q.ym] : null;
  return istObjekt(v) && Number.isInteger(v.version) && q.version <= v.version;
}

/* Mitteilungen aus Vergabe und Tausch ohne `tag` (Altbestand, Seiten mit älterem Stand): Der Tag steht nur im festen
   Titel („TT.MM.“). Jahr: das, mit dem er höchstens 31 Tage vor dem Anlegen oder danach liegt. */
const ALT_TITEL = /^(?:Du hast die Schicht am (\d\d)\.(\d\d)\.|Tausch am (\d\d)\.(\d\d)\. bestätigt)$/;
function tagAusAltTitel(n) {
  if (n.art !== "planGeaendert" || n.quelle !== undefined) return null;
  const t = ALT_TITEL.exec(String(n.titel));
  const erstellt = Date.parse(n.erstellt);
  if (!t || !Number.isFinite(erstellt)) return null;
  const frueh = new Date(erstellt - 31 * 86400000).toISOString().slice(0, 10);
  const jahr = Number(frueh.slice(0, 4));
  const tag = `${jahr}-${t[2] || t[4]}-${t[1] || t[3]}`;
  return tag >= frueh ? tag : `${jahr + 1}${tag.slice(4)}`;
}

/**
 * Ist diese Mitteilung für diese Person ein Hinweis auf einen Entwurf?
 * P18 Nr. 4 (Betreiberentscheidung 04.12.2026): Im Freigabemodell (Entwurfsmodell wirksam, dunkel hinter ENTWURFSMODELL_AN)
 * gilt eine Planmitteilung OHNE Tag auch dann als Entwurf, wenn sie keinen eindeutigen Veröffentlichungsbezug hat — sie
 * wird an Beschäftigte zurückgehalten (fail-closed). Ohne Schalter oder Marke: wie bisher (ohne Tag nichts zu prüfen).
 * @param {any} m  Betrieb
 * @param {any} n  Mitteilung
 * @param {any} p  Empfänger
 * @param {string} [heute]
 * @param {any} [an]  nur für Prüfungen (Vorgabe ENTWURFSMODELL_AN)
 */
export function betrifftEntwurf(m, n, p, heute = laufenderTag(), an = ENTWURFSMODELL_AN) {
  if (!n) return false;
  if (n.tag === undefined || n.tag === null) {
    if (p && SIEHT_ENTWUERFE.includes(p.rolle)) return false;
    /* Nur zusätzlich zurückhalten: ist der Titeltag kein Entwurfstag, gilt die Regel darunter unverändert. */
    const titelTag = tagAusAltTitel(n);
    if (titelTag && istEntwurfstag(m, titelTag, heute)) return true;
    const planmitteilung = PLAN_MITTEILUNG_ARTEN.includes(n.art) || n.ziel === "plan";
    /* wie entwurfsmodellAktiv: Schalter genau true UND Marke am Betrieb (der Schalterparameter nur für Prüfungen). */
    return planmitteilung && an === true && betriebMarkiert(m) && !veroeffentlichungsBezug(m, n);
  }
  if (p && SIEHT_ENTWUERFE.includes(p.rolle)) return false;
  if (typeof n.tag !== "string" || !TAG_FORM.test(n.tag)) return true;
  return istEntwurfstag(m, n.tag, heute);
}
