/* ==========================================================================
   VERWALTERKONTEN

   Der Betreiberzugang lief über ein einziges Geheimnis in der
   Umgebungsvariablen CENTRIC_ADMIN. Wer es kannte, konnte Zugänge für jeden
   Betrieb anlegen — und das Protokoll hielt davon nur einen Hashwert der
   Netzadresse fest.

   Drei Dinge gehen dabei nicht:

   Es lässt sich nicht entziehen. Scheidet jemand aus, muss das Geheimnis
   für alle gewechselt werden, und jedes Skript, das es benutzt, bricht.

   Es lässt sich nicht zuordnen. Nach einem Vorfall steht im Protokoll
   „jemand mit dem Verwaltungskennwort" — das ist keine Auskunft.

   Und es steht in einer Umgebungsvariablen, die jeder sieht, der die
   .env auf dem Server lesen kann.

   Jetzt gibt es benannte Konten: je Person ein eigener Schlüssel, einzeln
   widerrufbar, mit Namen im Protokoll. CENTRIC_ADMIN bleibt als
   Ursprungsschlüssel — er legt das erste Konto an und kann danach aus der
   Umgebung entfernt werden.
   ========================================================================== */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { verwalterWiderrufen, verwalterInsBuch } from "./widerrufbuch.mjs";

const hash = (s) => createHash("sha256").update(String(s)).digest("hex");

export const verwalterSchluessel = (roh) => `verwalter:${hash(roh)}`;

/** Zeitkonstanter Vergleich — sonst verrät die Laufzeit das Geheimnis. */
export function gleich(a, b) {
  const x = Buffer.from(String(a ?? "")), y = Buffer.from(String(b ?? ""));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** Ein neuer Schlüssel. Vier Blöcke, gut vorlesbar, ohne Verwechsler. */
export function neuerSchluessel() {
  const alphabet = "ACDEFGHJKLMNPQRTUVWXY34679";
  const block = () => Array.from(randomBytes(5))
    .map((b) => alphabet[b % alphabet.length]).join("");
  return `V-${block()}-${block()}-${block()}-${block()}`;
}

/**
 * Wer ist das? Prüft den mitgeschickten Schlüssel.
 *
 * Zwei Fälle sind erlaubt:
 *   ein benanntes Verwalterkonto — dann steht sein Name im Protokoll
 *   der Ursprungsschlüssel CENTRIC_ADMIN — solange er gesetzt ist
 *
 * `zweifaktorId` ist die volle Prüfsumme des Schlüssels — der Ort seines
 * zweiten Faktors (zweifaktor.mjs). Nur für den Server; sie gehört in keine
 * Antwort.
 *
 * @returns {Promise<{art: string, name: string, kennung: string,
 *   email: (string|null), zweifaktorId: string}|null>}
 */
export async function verwalterPruefen(store, roh) {
  if (!roh) return null;

  const eintrag = await store.get(verwalterSchluessel(roh), { type: "json" })
    .catch(() => null);
  if (eintrag) {
    if (eintrag.gesperrt) return null;
    /* E-M6 (widerrufbuch.mjs): Ein gesperrter Schlüssel steht außerhalb der gesicherten Ablage im Widerrufbuch und gilt
       nie wieder — auch wenn eine zurückgespielte ältere Sicherung ihn ungesperrt zeigt. Ist das Buch nicht prüfbar,
       gilt er ebenfalls nicht (fail-closed); der Ursprungsschlüssel CENTRIC_ADMIN hängt nicht am Buch. */
    try { if (await verwalterWiderrufen(store, hash(roh))) return null; } catch { return null; }
    if (eintrag.laeuftAb && new Date(eintrag.laeuftAb).getTime() < Date.now()) return null;
    return { art: "konto", name: eintrag.name, kennung: hash(roh).slice(0, 8),
      email: eintrag.email || null, zweifaktorId: hash(roh) };
  }

  const ursprung = process.env.CENTRIC_ADMIN;
  /* Nur vergleichen, wenn überhaupt einer gesetzt ist. Ein leerer
     Ursprungsschlüssel darf nicht auf eine leere Eingabe passen. */
  if (ursprung && gleich(roh, ursprung))
    return { art: "ursprung", name: "Ursprungsschlüssel", kennung: "ursprung", email: null,
      zweifaktorId: hash(roh) };

  return null;
}

/* W55 (Betreiberentscheidung 04.12.2026 nach 09:00 Nr. 5): Ein NEU ausgestellter Verwalterschlüssel gilt höchstens
   90 Tage — auch ohne Angabe und auch, wenn mehr verlangt wird (das E-8-Skript schickt unverändert "tage": 365 und zeigt
   das laeuftAb der Antwort). Bereits ausgestellte Schlüssel behalten ihr gespeichertes Ablaufdatum: Nichts hier rechnet
   einen bestehenden Eintrag neu (keine rückwirkende Verkürzung). Ab 21 Tagen vor Ablauf weisen Betreiberkonsole,
   /einrichten/umgebung, /gesund (Warnung) und deploy/betreiber/zugaenge-kontrolle.mjs auf die Erneuerung hin. */
export const VERWALTER_GUELTIG_TAGE = 90;
export const VERWALTER_HINWEIS_TAGE = 21;
const TAG_MS = 86400000;

/** Legt ein benanntes Konto an und gibt den Schlüssel genau einmal zurück. */
export async function verwalterAnlegen(store, { name, email, tage, durch }) {
  const roh = neuerSchluessel();
  const verlangt = Math.floor(Number(tage));
  const gilt = Number.isFinite(verlangt) && verlangt >= 1 ? Math.min(VERWALTER_GUELTIG_TAGE, verlangt) : VERWALTER_GUELTIG_TAGE;
  const laeuftAb = new Date(Date.now() + gilt * TAG_MS).toISOString();
  await store.setJSON(verwalterSchluessel(roh), {
    name: String(name).trim(),
    email: email ? String(email).trim() : null,
    angelegt: new Date().toISOString(),
    angelegtVon: durch || "unbekannt",
    laeuftAb,
    gesperrt: false,
  });
  return { schluessel: roh, kennung: hash(roh).slice(0, 8), laeuftAb };
}

/** Alle Konten — ohne die Schlüssel, die gibt es nur einmal. */
export async function verwalterListe(store) {
  const { blobs } = await store.list({ prefix: "verwalter:" }).catch(() => ({ blobs: [] }));
  const aus = [];
  for (const b of blobs) {
    const e = await store.get(b.key, { type: "json" }).catch(() => null);
    if (!e) continue;
    /* Ob ein zweiter Faktor eingerichtet ist — ja oder nein, nie mehr. */
    const zf = await store.get(`zweifaktor:${b.key.slice("verwalter:".length)}`, { type: "json" })
      .catch(() => null);
    aus.push({
      kennung: b.key.slice("verwalter:".length, "verwalter:".length + 8),
      zweifaktor: !!(zf && zf.stand === "aktiv"),
      name: e.name, email: e.email || null,
      angelegt: e.angelegt, angelegtVon: e.angelegtVon || null,
      laeuftAb: e.laeuftAb || null, gesperrt: !!e.gesperrt,
      abgelaufen: !!(e.laeuftAb && new Date(e.laeuftAb).getTime() < Date.now()),
    });
  }
  return aus.sort((a, b) => (a.angelegt < b.angelegt ? 1 : -1));
}

/** Wirft verwalterSperren, wenn die Sperre in der Ablage wirkt, das Widerrufbuch aber nicht geschrieben wurde. */
export class VerwalterBuchFehler extends Error {
  /** @param {number} gesperrt */
  constructor(gesperrt) { super("Widerruf wirksam, Widerrufbuch nicht beschrieben."); this.gesperrt = gesperrt; }
}

/**
 * Sperrt ein Konto. Gelöscht wird nicht — der Eintrag bleibt als Beleg
 * stehen, dass es dieses Konto gab und wann es endete.
 *
 * E-M6: zuerst in der Ablage (wirkt sofort), dann im Widerrufbuch — sonst
 * lebte der Schlüssel nach dem Zurückspielen einer älteren Sicherung wieder
 * auf. Scheitert das Buch: VerwalterBuchFehler (die Sperre wirkt trotzdem;
 * der nächste Widerruf oder Serverstart sammelt sie ein).
 */
export async function verwalterSperren(store, kennung) {
  const { blobs } = await store.list({ prefix: `verwalter:${kennung}` })
    .catch(() => ({ blobs: [] }));
  let n = 0;
  const hashes = [];
  for (const b of blobs) {
    const e = await store.get(b.key, { type: "json" }).catch(() => null);
    if (!e) continue;
    hashes.push(b.key.slice("verwalter:".length));
    if (e.gesperrt) continue;
    await store.setJSON(b.key, { ...e, gesperrt: true, gesperrtAm: new Date().toISOString() });
    n++;
  }
  if (hashes.length) {
    try { await verwalterInsBuch(store, hashes, "verwalter-gesperrt"); }
    catch { throw new VerwalterBuchFehler(n); }
  }
  return n;
}

/**
 * Hat irgendein nutzbarer Verwalterschlüssel einen aktiven zweiten Faktor?
 * Dann gilt die Pflicht für alle (einrichten.mjs, WP-32 M1): Ein Schlüssel
 * ohne zweiten Faktor wäre sonst der Weg um ihn herum. Gezählt werden
 * benannte Konten, die weder gesperrt noch abgelaufen sind, und der
 * Ursprungsschlüssel, solange er gesetzt ist.
 *
 * Fail-closed: Wirft die Ablage, gilt die Pflicht.
 */
export async function verwalterZweifaktorIrgendwo(store) {
  try {
    const { blobs } = await store.list({ prefix: "verwalter:" });
    for (const b of blobs) {
      const e = await store.get(b.key, { type: "json" });
      if (!e || e.gesperrt) continue;
      if (e.laeuftAb && new Date(e.laeuftAb).getTime() < Date.now()) continue;
      const zf = await store.get(`zweifaktor:${b.key.slice("verwalter:".length)}`, { type: "json" });
      if (zf && zf.stand === "aktiv") return true;
    }
    const ursprung = process.env.CENTRIC_ADMIN;
    if (ursprung) {
      const zf = await store.get(`zweifaktor:${hash(ursprung)}`, { type: "json" });
      if (zf && zf.stand === "aktiv") return true;
    }
    return false;
  } catch { return true; }
}

/**
 * W55: Wann läuft der Verwalterzugang ab? Maßgeblich ist der am längsten gültige aktive Schlüssel (nicht gesperrt, nicht
 * abgelaufen); ist einer unbefristet (früher ausgestellt), gibt es keinen Ablauf. „warnung“ ab VERWALTER_HINWEIS_TAGE
 * vor Ablauf — nie ein Fehler. Ohne Namen; Kennungen nur in `schluessel` (für die Betreiberkonsole).
 * @param {Array<any>} liste  verwalterListe
 * @param {{jetzt?: number}} [o]
 */
export function verwalterAblaufLage(liste, { jetzt = Date.now() } = {}) {
  const aktiv = (Array.isArray(liste) ? liste : []).filter((v) => v && !v.gesperrt && !v.abgelaufen
    && !(v.laeuftAb && Date.parse(v.laeuftAb) < jetzt));
  const tageBis = (iso) => Math.floor((Date.parse(iso) - jetzt) / TAG_MS);
  const schluessel = aktiv.map((v) => ({ kennung: v.kennung, laeuftAb: v.laeuftAb || null,
    tageBisAblauf: v.laeuftAb ? tageBis(v.laeuftAb) : null }));
  const unbefristet = aktiv.some((v) => !v.laeuftAb);
  const spaetester = unbefristet || !aktiv.length ? null
    : aktiv.map((v) => v.laeuftAb).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const tageBisAblauf = spaetester ? tageBis(spaetester) : null;
  const warnung = spaetester !== null && Date.parse(spaetester) - jetzt <= VERWALTER_HINWEIS_TAGE * TAG_MS;
  return {
    stufe: warnung ? "warnung" : "ok", aktiv: aktiv.length, laeuftAb: spaetester, tageBisAblauf, schluessel,
    hinweis: warnung ? `Der Verwalterschlüssel läuft am ${spaetester.slice(0, 10)} ab (in ${tageBisAblauf} Tagen). `
      + "Rechtzeitig einen neuen ausstellen (docs/BETREIBER-ZUGAENGE-ERNEUERN.md); neue Schlüssel gelten 90 Tage." : null,
  };
}

/** W55, für /gesund: nur Stufe und Zahlen, keine Kennungen. */
export async function verwalterAblaufPruefen(store, { jetzt = Date.now() } = {}) {
  const l = verwalterAblaufLage(await verwalterListe(store), { jetzt });
  return { stufe: l.stufe, aktiv: l.aktiv, tageBisAblauf: l.tageBisAblauf };
}

/** Wie viele Konten gibt es, die nicht gesperrt und nicht abgelaufen sind? */
export async function verwalterAktiv(store) {
  return (await verwalterListe(store)).filter((v) => !v.gesperrt && !v.abgelaufen).length;
}
