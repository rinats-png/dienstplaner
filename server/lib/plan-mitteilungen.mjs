/* ==========================================================================
   MITTEILUNGEN BEIM VERÖFFENTLICHEN (WP-23 Option C, P18-5)

   docs/acc45/P18-SCHNITT.md (P18-5); MITTEILUNG-E-2 (BETREIBERAUFGABEN 8b entschieden, 8a offen).
   Rein: baut die Mitteilungen einer Veröffentlichung; plan-veroeffentlichen.mjs hängt sie im selben Schreiben an
   und nennt dem Aufrufer die neuen Kennungen, daten.mjs stellt sie nach dem Schreiben über versand.mjs zu.
   - Empfänger: nur Personen mit eigener Änderung an einem Tag nach heute (Differenz der veröffentlichten Fassung),
     aktiv (personengueltig.mjs aktivePerson: eindeutig, nicht anonymisiert, Status aktiv, kein Austritt vor heute,
     Zugänge ruhen nicht). Erste Version: die im Monat Eingeplanten (mindestens ein
     künftiger Dienst), ohne Tagesliste.
   - Inhalt: Tag, Dienst alt → neu, Zeitpunkt der Veröffentlichung, Verweis auf den eigenen Plan. Keine Gründe, keine
     anderen Personen, nicht die veröffentlichende Person im Text (sie steht in `quelle.von`). Mail und Push sind
     ohnehin neutral (zustellregeln.mjs hinweis: nur die Art).
   - Abwesenheiten (Review W6b zu P18-4b): Die veröffentlichte Fassung trägt keine Abwesenheiten. Tage, an denen die
     Person abwesend ist, fehlen in ihrer Mitteilung (keine Dienstpflicht nahelegen); bleibt kein Tag, gibt es keine
     Mitteilung. Jede Mitteilung trägt nur Tage der empfangenden Person, also nie die Abwesenheit einer anderen.
   - Kennung n-pub-<Hash(Mandant, Monat, Version, Person)>: Wiederholung erzeugt keine zweite. Eine gleichnamige
     Mitteilung ohne Serverquelle (vom Client vorab angelegt) wird ersetzt, damit sie nichts unterdrückt.
   - Wiederherstellung, Entwurfsänderungen, Migration: keine Mitteilung (dieses Modul wird nur beim Veröffentlichen
     gerufen).
   ========================================================================== */
import { sha256Hex } from "./monatsabschluss.mjs";
import { servermitteilung } from "./mitteilungen.mjs";
import { aktivePerson } from "./personengueltig.mjs";

/** Satz zur CENTRIC-Mitwirkung (MITTEILUNG-E-2, BETREIBERAUFGABEN 8a; Betreiberentscheidung 2026-12-19 07:26 CET,
    § 6.4 br-rechte=JA): Ausgabe ist eingeschaltet. Wortlaut vorläufig. */
export const MITWIRKUNG_HINWEIS_AUSGEBEN = true;
export const HINWEIS_MITWIRKUNG = "Bei der Erstellung dieses Plans hat CENTRIC unterstützt; verantwortlich für die Veröffentlichung ist die veröffentlichende Person.";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const WOCHENTAGE = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const TAGE_HOECHSTENS = 6;
/** Quellen der Mitteilungen dieses Moduls: Veröffentlichung (P18-5) und Sofortänderung (P18-8a, E-2 a). */
const QUELLEN = ["veroeffentlichung", "sofortaenderung"];

/** Kennung der Mitteilung an eine Person zu einer Version. */
export const mitteilungKennung = (mandantId, ym, version, personId) =>
  `n-pub-${sha256Hex(`${mandantId}|${ym}|${version}|${personId}`).slice(0, 24)}`;

const monatText = (ym) => `${MONATE[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const tagText = (d) => `${WOCHENTAGE[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${d.slice(8, 10)}.${d.slice(5, 7)}.`;
const zeitText = (am) => {
  const ms = typeof am === "number" ? am : am instanceof Date ? am.getTime() : typeof am === "string" ? Date.parse(am) : NaN;
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit",
    year: "numeric", hour: "2-digit", minute: "2-digit" });
};

/* Dieselbe Regel wie die Fachprüfung (fachpruefung.mjs): eine Abwesenheit, die den Tag umfasst. */
function abwesend(m, pid, d) {
  return (Array.isArray(m.abwesenheiten) ? m.abwesenheiten : [])
    .some((a) => istObjekt(a) && String(a.personId) === String(pid) && a.von <= d && a.bis >= d);
}
function dienstName(m, id) {
  if (typeof id !== "string" || id === "-" || !id) return "frei";
  const d = (Array.isArray(m.dienstarten) ? m.dienstarten : []).find((x) => istObjekt(x) && x.id === id);
  return d && typeof d.name === "string" && d.name.trim() ? d.name.trim() : id;
}

/**
 * Die Mitteilungen einer Veröffentlichung (rein).
 * @param {any} m Betrieb VOR der Veröffentlichung (Personen, Dienstarten, Abwesenheiten, vorhandene Mitteilungen)
 * @param {{ ym: string, version: number, diff: Array<{person: string, tag: string, vorher: string|null, nachher: string|null}>,
 *   nachher: any, heute: string, am: string, von: string, erste: boolean, quelleArt?: "veroeffentlichung"|"sofortaenderung", abTag?: string,
 *   mitwirkung?: Set<string>|null, hinweisAusgeben?: boolean }} o
 * @returns {any[]} neue Mitteilungen (ohne die schon vorhandenen Kennungen)
 */
export function veroeffentlichungsMitteilungen(m, { ym, version, diff, heute, am, von, erste, quelleArt = "veroeffentlichung", abTag = heute,
  mitwirkung = null, hinweisAusgeben = MITWIRKUNG_HINWEIS_AUSGEBEN }) {
  const sofort = quelleArt === "sofortaenderung";
  if (!istObjekt(m) || !Array.isArray(diff)) return [];
  const vorhanden = new Set((Array.isArray(m.nachrichten) ? m.nachrichten : [])
    .filter((n) => istObjekt(n) && istObjekt(n.quelle) && QUELLEN.includes(n.quelle.art)).map((n) => String(n.id)));
  /** @type {Map<string, any[]>} */
  const je = new Map();
  for (const d of diff) {
    /* Veröffentlichen: nur Tage nach heute; Sofortänderung (P18-8b): ab heute, mit laufender Nacht von gestern ab gestern (M-3). */
    if (!istObjekt(d) || typeof d.tag !== "string" || !TAG.test(d.tag) || (sofort ? d.tag < abTag : d.tag <= heute)
      || !d.tag.startsWith(`${ym}-`)) continue;
    const pid = String(d.person);
    if (!aktivePerson(m, pid, heute) || abwesend(m, pid, d.tag)) continue;
    if (erste && (typeof d.nachher !== "string" || d.nachher === "-")) continue;   // erste Version: nur Eingeplante
    if (!je.has(pid)) je.set(pid, []);
    je.get(pid).push(d);
  }
  const zeit = zeitText(am);
  const zeitHinweis = zeit ? `am ${zeit} Uhr` : "Zeitpunkt nicht verfügbar";
  const out = [];
  for (const [pid, tage] of [...je.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const id = mitteilungKennung(String(m.id), ym, version, pid);
    if (vorhanden.has(id)) continue;
    let art, titel, text;
    if (erste) {
      art = "planFreigegeben"; titel = "Dienstplan veröffentlicht";
      text = `Dein Dienstplan für ${monatText(ym)} ist veröffentlicht (${zeitHinweis}). Die Einzelheiten stehen in deinem Dienstplan.`;
    } else {
      tage.sort((x, y) => (x.tag < y.tag ? -1 : 1));
      const liste = tage.slice(0, TAGE_HOECHSTENS).map((d) => `${tagText(d.tag)}: ${dienstName(m, d.vorher)} → ${dienstName(m, d.nachher)}`);
      const rest = tage.length - liste.length;
      art = "planGeaendert"; titel = "Dienstplan geändert";
      text = `Dein Dienstplan für ${monatText(ym)} wurde geändert (${sofort ? "sofort wirksam" : "veröffentlicht"} ${zeitHinweis}): ${liste.join("; ")}`
        + `${rest > 0 ? `; und ${rest} weitere Tage` : ""}. Die Einzelheiten stehen in deinem Dienstplan.`;
    }
    /* P18-5 c: nur bei tatsächlicher Mitwirkung an einer eigenen Zelle — und nur, wenn die Ausgabe freigegeben ist. */
    if (hinweisAusgeben === true && mitwirkung instanceof Set && mitwirkung.has(pid)) text = `${text} ${HINWEIS_MITWIRKUNG}`;
    out.push(servermitteilung({ id, personId: pid, art, titel, text, ziel: "plan", quelle: { art: sofort ? "sofortaenderung" : "veroeffentlichung", ym, version, von } }));
  }
  return out;
}

/** Hängt die Mitteilungen an (rein); eine gleichnamige ohne Serverquelle wird ersetzt. */
export function mitteilungenAnhaengen(m, neue) {
  if (!neue.length) return m;
  const ids = new Set(neue.map((n) => n.id));
  const alt = (Array.isArray(m.nachrichten) ? m.nachrichten : []).filter((n) => !(istObjekt(n) && ids.has(String(n.id))));
  return { ...m, nachrichten: [...neue, ...alt] };
}
