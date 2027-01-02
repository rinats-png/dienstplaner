/* ==========================================================================
   PILOT-RÜCKMELDUNGEN UND SUPPORTANFRAGEN (Betreiberbeschlüsse 106 und 107, Option C)

   Ein System für beides: Fehler, Funktionswunsch, Bedienungsproblem, Frage, Onboarding-Termin und die Rückmeldung an
   Tag 0, 7, 30 und 60. Getrennt vom Bestand, ein Schlüssel je Raum und Betrieb, `rueckmeldung:<raum>:<mandantId>`.

   Sichtbar nur in Pilotbetrieben (preisgestaltung.pilot, gesetzt vom Betreiber; lib/paketstand.mjs) und bis
   NACHLAUF_TAGE nach dem Ende. Kein Versand, kein externer Dienst: Erinnert wird in der Anwendung.
   ========================================================================== */
import { pilotAktiv } from "./paketstand.mjs";
import { anonymeKennungen } from "./plan-nachtrag-daten.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";

export const PHASEN = Object.freeze([["tag0", 0], ["tag7", 7], ["tag30", 30], ["tag60", 60]].map(([id, tag]) => Object.freeze({ id, tag })));
export const ARTEN = Object.freeze(["fehler", "wunsch", "bedienung", "frage", "onboarding"]);
export const STATUS = Object.freeze(["offen", "in_arbeit", "erledigt"]);
/** Die strukturierte Feedbackphase richtet sich an die, die den Betrieb planen. */
export const PHASEN_ROLLEN = Object.freeze(["leitung", "planer"]);
export const GRENZEN = Object.freeze({ text: 2000, antwort: 2000, jePersonOffen: 20, jeBetrieb: 300 });
/** Nach dem Pilotende bleibt der Weg so lange offen (Abschlussbewertung). */
export const NACHLAUF_TAGE = 30;
export const PRAEFIX = "rueckmeldung:";

export const rueckmeldungSchluessel = (raum, mandantId) => `${PRAEFIX}${raum}:${mandantId}`;

const liste = (w) => (Array.isArray(w) ? w : []);
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const tagGueltig = (t) => typeof t === "string" && TAG_RE.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const tagPlus = (tag, n) => new Date(Date.parse(`${tag}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Pilotbeginn, auf den sich die Phasen beziehen: laufender Pilot, sonst ein vor Kurzem beendeter. Ohne Pilot null. */
export function pilotBeginn(m, heute) {
  if (!tagGueltig(heute)) return null;
  const pg = (m && m.preisgestaltung) || {};
  if (pilotAktiv(m)) return pg.pilot.seit;
  const kurz = liste(pg.pilotHistorie).filter((h) => h && tagGueltig(h.seit) && tagGueltig(h.bis)
    && tagPlus(h.bis, NACHLAUF_TAGE) >= heute).sort((a, b) => a.bis.localeCompare(b.bis)).at(-1);
  return kurz ? kurz.seit : null;
}

/**
 * Einheitliche Lesesicht auf den Pilotstart eines Betriebs (ID 63).
 * Einzige Quelle ist `preisgestaltung.pilot.seit`; startet nie neu und speichert nichts.
 * @param {any} m Betrieb
 * @returns {{ aktiv: boolean, seit: string|null, bereitsGestartet: boolean }}
 */
export function pilotStartInfo(m) {
  const pg = (m && typeof m === "object" && m.preisgestaltung && typeof m.preisgestaltung === "object")
    ? m.preisgestaltung : {};
  if (pilotAktiv(m)) {
    return { aktiv: true, seit: pg.pilot.seit, bereitsGestartet: true };
  }
  const hist = liste(pg.pilotHistorie).filter((h) => h && tagGueltig(h.seit));
  if (hist.length > 0) {
    const letzte = [...hist].sort((a, b) => String(a.seit).localeCompare(String(b.seit))).at(-1);
    return { aktiv: false, seit: letzte.seit, bereitsGestartet: true };
  }
  return { aktiv: false, seit: null, bereitsGestartet: false };
}

/** Die Phasen aus Sicht einer Person: erreicht, abgegeben, und welche gerade erinnert wird (die zuletzt erreichte). */
export function phasenStand(beginn, heute, eintraege, personId) {
  const fertig = new Set(liste(eintraege).filter((e) => e.art === "phase" && e.pilotSeit === beginn && String(e.personId) === String(personId))
    .map((e) => e.phase));
  const phasen = PHASEN.map((p) => ({ id: p.id, ab: tagPlus(beginn, p.tag), erreicht: tagPlus(beginn, p.tag) <= heute, abgegeben: fertig.has(p.id) }));
  const letzte = phasen.filter((p) => p.erreicht).at(-1);
  return { phasen, faellig: letzte && !letzte.abgegeben ? letzte.id : null };
}

const textFeld = (w, max) => {
  if (typeof w !== "string") return null;
  /* Steuerzeichen außer Zeilenumbruch und Tabulator haben in einer Meldung nichts verloren. */
  const t = [...w.replace(/\r\n?/g, "\n")].filter((z) => z === "\n" || z === "\t" || (z >= " " && z !== "\u007f")).join("").trim();
  return t.length <= max ? t : null;
};

export const BROWSER = Object.freeze(["Firefox", "Edge", "Chrome", "Safari", "Andere"]);

/** Die freiwilligen Diagnoseangaben: nur Browserfamilie und Fenstergröße, sonst nichts. */
function diagnoseFeld(w) {
  if (!w || typeof w !== "object") return null;
  const d = {};
  if (BROWSER.includes(w.browser)) d.browser = w.browser;
  if (typeof w.fenster === "string" && /^[0-9]{2,5}x[0-9]{2,5}$/.test(w.fenster)) d.fenster = w.fenster;
  return Object.keys(d).length ? d : null;
}

/** Prüft die Eingabe einer Meldung. @returns {{ ok: boolean, text?: string, werte?: any }} */
export function meldungPruefen(r) {
  const ab = (text) => ({ ok: false, text });
  const phase = r.art === "phase";
  if (!phase && !ARTEN.includes(r.art)) return ab("Bitte wähle die Art der Meldung.");
  const text = textFeld(r.text, GRENZEN.text);
  if (text === null) return ab(`Der Text darf höchstens ${GRENZEN.text} Zeichen haben.`);
  if (!phase) {
    if (!text) return ab("Bitte beschreibe kurz, worum es geht.");
    const diagnose = diagnoseFeld(r.diagnose);
    return { ok: true, werte: { art: r.art, text, ...(diagnose ? { diagnose } : {}) } };
  }
  if (!PHASEN.some((p) => p.id === r.phase)) return ab("Unbekannter Zeitpunkt.");
  if (!Number.isInteger(r.bewertung) || r.bewertung < 0 || r.bewertung > 10) return ab("Bitte bewerte von 0 bis 10.");
  return { ok: true, werte: { art: "phase", phase: r.phase, bewertung: r.bewertung, text } };
}

/** Ein unlesbarer Stand wirft (nie still als leer behandeln und überschreiben). @returns {Promise<any[]>} */
export async function rueckmeldungenLesen(store, raum, mandantId) {
  const o = await store.get(rueckmeldungSchluessel(raum, mandantId), { type: "json" });
  if (o === null || o === undefined) return [];
  if (!Array.isArray(o.eintraege)) throw Object.assign(new Error("Rückmeldungen: Ablage unlesbar"), { code: "BESTAND_UNLESBAR" });
  return o.eintraege;
}

/** Lesen, ändern, schreiben unter der Raumsperre. `aendern` gibt die neue Liste oder null (nichts schreiben). */
export function rueckmeldungenAendern(store, raum, mandantId, aendern) {
  return unterRaumsperre(raum, async () => {
    const neu = aendern(await rueckmeldungenLesen(store, raum, mandantId));
    if (neu === null) return false;
    const schluessel = rueckmeldungSchluessel(raum, mandantId);
    if (neu.length) await store.setJSON(schluessel, { v: 1, raum, mandantId, eintraege: neu });
    else await store.delete(schluessel);
    return true;
  });
}

/** Alle Betriebe mit Meldungen (Betreiber). @returns {Promise<Array<{ raum: string, mandantId: string, eintraege: any[] }>>} */
export async function rueckmeldungenAlle(store) {
  const { blobs } = await store.list({ prefix: PRAEFIX });
  const aus = [];
  for (const b of blobs) {
    const o = await store.get(b.key, { type: "json" });
    if (o && Array.isArray(o.eintraege)) aus.push({ raum: o.raum, mandantId: o.mandantId, eintraege: o.eintraege });
  }
  return aus;
}

/** Art. 15: die eigenen Meldungen. */
export function rueckmeldungenFuerPerson(eintraege, personId) {
  return liste(eintraege).filter((e) => String(e.personId) === String(personId)).map(eintragSicht);
}

/** Was eine Person von ihrer eigenen Meldung sieht (ohne interne Felder). */
export function eintragSicht(e) {
  return { id: e.id, am: e.am, art: e.art, text: e.text, status: e.status,
    ...(e.art === "phase" ? { phase: e.phase, bewertung: e.bewertung } : {}),
    ...(e.diagnose ? { diagnose: e.diagnose } : {}),
    ...(e.antwort ? { antwort: e.antwort, antwortAm: e.antwortAm } : {}) };
}

/** Nur Meldungen von Personen, die es im Betrieb noch gibt und die nicht anonymisiert sind (Freitext kann sie erkennbar machen). */
export function rueckmeldungenSicht(eintraege, personen) {
  const anonym = anonymeKennungen(personen);
  const da = new Set(liste(personen).filter(Boolean).map((p) => String(p.id)).filter((id) => !anonym.has(id)));
  return liste(eintraege).filter((e) => da.has(String(e.personId)));
}

/** Nach dem Entfernen oder Anonymisieren von Personen: deren Meldungen physisch entfernen. Ohne Personenliste nichts. */
export function rueckmeldungenNachfuehren(store, raum, m) {
  if (!Array.isArray(m.personen)) return Promise.resolve(false);
  return rueckmeldungenAendern(store, raum, m.id, (vorher) => {
    const neu = rueckmeldungenSicht(vorher, m.personen);
    return neu.length === vorher.length ? null : neu;
  });
}
