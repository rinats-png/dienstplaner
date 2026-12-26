/* ==========================================================================
   VERKNÜPFUNGEN (WP-37)

   Das Manifest bietet auf dem Startbildschirm zwei Verknüpfungen an:
     /?ansicht=meine   Meine Schichten
     /?ansicht=krank   Krank melden

   verknuepfungsZiel macht aus der Adresszeile ein Ziel — oder nichts. Es gibt
   eine feste Liste; alles andere (andere Ansichten, doppelte Angaben,
   Groß-/Kleinschreibung, Fremdes) wird ignoriert. Welche Ansicht die Person
   tatsächlich sehen darf, entscheidet weiterhin die Oberfläche anhand ihrer
   Navigation und ihrer Rechte — hier wird kein Recht vergeben.
   ========================================================================== */
import { NAV_KUNDE, ansichtErlaubt } from "./app/navigation.js";

/* W5: Dieselbe Adresse öffnet seit dem Klick auf eine Push-Mitteilung jede
   Ansicht der Kundennavigation (der Server schickt das Stichwort der
   Ansicht, zustellregeln.mjs pushZiel; der Dienstarbeiter macht daraus
   „/?ansicht=<stichwort>“) — und nach einer Import-Übernahme „Personal“.
   Zwei Stichworte des Servers heißen anders als ihre Ansicht (ALIAS).
   Ob die Person die Ansicht sehen darf, entscheidet verknuepfungAnwenden
   mit ihrer Navigation; die Liste hier vergibt kein Recht. */
const ANSICHTEN = new Set(["meine", ...NAV_KUNDE.map(([id]) => id)]);
const ALIAS = Object.freeze({ notruf: "notrufe", tausch: "boerse" });
/* Auf dem Telefon (reine Beschäftigte) gibt es Reiter statt Ansichten. */
const MOBIL_REITER = Object.freeze({ meine: "plan", boerse: "anliegen", antraege: "anliegen" });
const eigen = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function verknuepfungsZiel(suche) {
  let p;
  try { p = new URLSearchParams(String(suche || "")); } catch { return null; }
  const alle = p.getAll("ansicht");
  if (alle.length !== 1) return null;
  const a = alle[0];
  if (a === "krank") return { art: "krank" };
  if (!/^[a-z]{1,20}$/.test(a)) return null;
  const id = eigen(ALIAS, a) ? ALIAS[a] : a;
  if (ANSICHTEN.has(id)) return { art: "ansicht", id };
  return null;
}

/** Die Adresse, die eine Ansicht öffnet (Import: zurück zu „Personal“). */
export const verknuepfungsAdresse = (id) => `/?ansicht=${encodeURIComponent(id)}`;

/**
 * Was passiert mit einem Ziel für diese Person? Reine Funktion; die Liste der
 * erlaubten Ansichten (Navigation samt Rechten) liefert die Oberfläche.
 *   { art: "ansicht", id, mobilTab } | { art: "krank", personId } | null
 * - Eine Ansicht nur, wenn sie in der Navigation der Person steht.
 * - Krank melden nie für den Betreiber (er hat keine Person im Betrieb).
 * - Auf dem Telefon (reine Mitarbeitende) gibt es keine Ansichten, sondern
 *   Reiter: „meine“ ist dort der Reiter „plan“.
 */
export function verknuepfungAnwenden({ betreiber, navIds, personId, mobil }, ziel) {
  if (!ziel) return null;
  if (ziel.art === "ansicht") {
    const inNav = Array.isArray(navIds) && navIds.includes(ziel.id);
    const reiter = mobil && eigen(MOBIL_REITER, ziel.id) ? MOBIL_REITER[ziel.id] : null;
    /* W5: Auf dem Telefon führt ein Reiter auch dann, wenn die Ansicht nicht in der Navigation steht (Anträge: der
       Reiter „anliegen“ zeigt nur die eigenen); die Ansicht bleibt dann „start“. */
    if (!inNav && !reiter) return null;
    return { art: "ansicht", id: inNav ? ziel.id : "start", mobilTab: reiter };
  }
  if (ziel.art === "krank") return betreiber || !personId ? null : { art: "krank", personId };
  return null;
}

/** Adresse ohne den Verknüpfungsparameter (Pfad, übrige Angaben und Anker bleiben). */
export function ohneVerknuepfung(href) {
  const u = new URL(href);
  u.searchParams.delete("ansicht");
  return u.pathname + u.search + u.hash;
}

/**
 * Wie verknuepfungFuer in mobil.jsx, für Sitzungen eines Betriebs (der Betreiber bekommt keine Mitteilungen):
 * Navigation samt Rechten der Oberfläche. Für die Nachricht des Dienstarbeiters bei offenem Fenster.
 */
export function verknuepfungFuerKunde(sitz, ziel) {
  if (!sitz || sitz.rolle === "betreiber" || !sitz.person || !sitz.mandant) return null;
  const navIds = NAV_KUNDE.filter(([, , recht]) => ansichtErlaubt(sitz, recht)).map(([id]) => id);
  const mobil = sitz.person.rolle === "mitarbeiter" && sitz.person.imSchichtdienst !== false;
  return verknuepfungAnwenden({ betreiber: false, navIds, personId: sitz.person.id, mobil }, ziel);
}

/** Wohin führt eine Mitteilung des Postfachs? Dasselbe Ziel wie der Klick auf die Push-Mitteilung; null: kein Sprung. */
export function mitteilungsSprung(sitz, n) {
  const z = n && typeof n.ziel === "string" ? verknuepfungsZiel(`?ansicht=${n.ziel}`) : null;
  return z && z.art === "ansicht" ? verknuepfungFuerKunde(sitz, z) : null;
}

/* Nachricht des Dienstarbeiters (public/sw.js, notificationclick bei offenem Fenster). */
export const VERKNUEPFUNG_NACHRICHT = "verknuepfung-oeffnen";

/** Aus der Nachricht des Dienstarbeiters ein Ziel — nur die Verknüpfungsadresse einer Ansicht, sonst null. */
export function zielAusNachricht(daten) {
  if (!daten || typeof daten !== "object" || daten.art !== VERKNUEPFUNG_NACHRICHT || typeof daten.adresse !== "string") return null;
  const t = /^\/\?ansicht=([a-z]{1,20})$/.exec(daten.adresse);
  const z = t ? verknuepfungsZiel(`?ansicht=${t[1]}`) : null;
  return z && z.art === "ansicht" ? z : null;
}

/* Reiter der Telefonschale: Die Oberfläche meldet ihn als Fensterereignis, die Schale (mobil.jsx) hört darauf. */
const REITER_EREIGNIS = "verknuepfung-reiter";
export function reiterMelden(reiter) {
  if (typeof window !== "undefined" && reiter) window.dispatchEvent(new CustomEvent(REITER_EREIGNIS, { detail: reiter }));
}
/** @param {(reiter: string) => void} setTab @returns {() => void} Abmelden */
export function reiterHoeren(setTab) {
  if (typeof window === "undefined") return () => {};
  const f = (e) => { if (e && typeof e.detail === "string") setTab(e.detail); };
  window.addEventListener(REITER_EREIGNIS, f);
  return () => window.removeEventListener(REITER_EREIGNIS, f);
}
