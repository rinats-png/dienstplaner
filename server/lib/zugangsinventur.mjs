/* ==========================================================================
   B3-1 — INVENTUR DER ZUGÄNGE OHNE PERSON (P18-SCHNITT, B-3; KENNUNG-E-5)

   Wie viele Zugangscodes tragen keine Person — je Betrieb und Rolle? Das ist
   die Ausgangszahl für den Übergang zu personengebundenen Zugängen (B3-2
   Hinweis, B3-4 Frist von 60 Tagen je Betrieb ab Aktivierung).

   Nur lesend und nur Zahlen: keine Codes, keine Prüfsummen (auch keine
   gekürzten), keine Zugangsnamen, keine Personenkennungen. Der Betrieb heißt
   hier nach Raum und Betriebskennung (`mandantId`), ältere Codes ohne Kennung
   nach ihrer Position (`#<n>`). Kein Zugang wird geändert.

   Gezählt wird nur, was heute einen Betrieb öffnen kann. Als Zahl ausgewiesen,
   aber nicht je Betrieb: Demozugänge, gesperrte, abgelaufene, Betreibercodes,
   Sicherungscodes (`nurSicherung`) und unlesbare Einträge. Ein offener
   Erstanmeldecode (erstleitung.mjs) bindet bei der Erstanmeldung eine Person;
   er steht getrennt unter `erstanmeldung`, nicht unter `ohnePerson`.

   Platzhalter (W1-L1): Seit 2026-12-03 bindet der Selbststart jeden Code an
   eine eigens angelegte Person („Planung (bitte umbenennen)“ …). Solche Codes
   sind formal personengebunden, aber gemeinsam nutzbar; sie stehen unter
   `mitPlatzhalter`, nicht unter `mitPerson`. Erkannt am ZUGANG, nicht am Namen:
   `selbstAngelegt === true` (setzt nur POST /starten), Rolle nicht `leitung`
   (der Leitungscode ist der persönliche Code der Person, die gestartet hat),
   Person gesetzt. Die Person selbst trägt kein Merkmal — eine Umbenennung
   ändert die Zählung daher nicht; ein Code ohne Person bleibt `ohnePerson`.

   Kontozugänge (E-Mail und Passwort) tragen immer eine Person und liegen
   nicht im Kontenspeicher der Codes; sie sind hier nicht enthalten.
   ========================================================================== */

import { erstleitungOffen } from "./erstleitung.mjs";
import { alleKonten } from "./konten.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ohnePerson = (p) => p === null || p === undefined || (typeof p === "string" && p.trim() === "");
const ROLLE = /^[a-z]{2,24}$/;

/** Selbststart-Code einer Nicht-Leitungsrolle mit Person (W1-L1) — Merkmal am Zugang, nie der Name. */
export const platzhalterZugang = (k) => istObjekt(k) && k.selbstAngelegt === true && k.rolle !== "leitung" && !ohnePerson(k.person);

/** B-3 Nachtrag: die Personen eines Raums hinter einem Platzhaltercode (Kennungen als Text). Liest nur die Zugänge. */
export async function platzhalterPersonen(store, raum) {
  const konten = await alleKonten(store);
  return new Set(Object.values(konten || {}).filter((k) => platzhalterZugang(k) && k.bestand === raum).map((k) => String(k.person)));
}

/**
 * @param {Record<string, any>|null|undefined} konten  Prüfsumme → Zugang (alleKonten)
 * @param {{ jetzt?: number }} [o]
 */
export function zugangsInventur(konten, { jetzt = Date.now() } = {}) {
  const ausgenommen = { demo: 0, gesperrt: 0, abgelaufen: 0, betreiber: 0, sicherung: 0, unlesbar: 0 };
  /** @type {Map<string, any>} */
  const betriebe = new Map();
  const eintraege = istObjekt(konten) ? Object.values(/** @type {object} */ (konten)) : [];
  for (const k of eintraege) {
    if (!istObjekt(k) || typeof k.bestand !== "string" || !k.bestand) { ausgenommen.unlesbar += 1; continue; }
    if (k.rolle === "betreiber") { ausgenommen.betreiber += 1; continue; }
    if (k.demo === true) { ausgenommen.demo += 1; continue; }
    if (k.nurSicherung) { ausgenommen.sicherung += 1; continue; }
    if (k.gesperrt) { ausgenommen.gesperrt += 1; continue; }
    if (k.laeuftAb && !(new Date(k.laeuftAb).getTime() >= jetzt)) { ausgenommen.abgelaufen += 1; continue; }
    const rolle = typeof k.rolle === "string" && ROLLE.test(k.rolle) ? k.rolle : "unbekannt";
    const betrieb = typeof k.mandantId === "string" && k.mandantId ? k.mandantId : `#${Number(k.betrieb ?? 0) || 0}`;
    const schluessel = `${k.bestand}\u0000${betrieb}`;
    let b = betriebe.get(schluessel);
    if (!b) {
      b = { raum: k.bestand, betrieb, ohnePerson: 0, mitPerson: 0, mitPlatzhalter: 0, erstanmeldung: 0, rollen: {} };
      betriebe.set(schluessel, b);
    }
    if (erstleitungOffen(k, jetzt)) { b.erstanmeldung += 1; continue; }
    const r = b.rollen[rolle] || (b.rollen[rolle] = { ohnePerson: 0, mitPerson: 0, mitPlatzhalter: 0 });
    if (ohnePerson(k.person)) { b.ohnePerson += 1; r.ohnePerson += 1; }
    else if (platzhalterZugang(k)) { b.mitPlatzhalter += 1; r.mitPlatzhalter += 1; }
    else { b.mitPerson += 1; r.mitPerson += 1; }
  }
  const liste = [...betriebe.values()].sort((x, y) => y.ohnePerson - x.ohnePerson
    || x.raum.localeCompare(y.raum) || x.betrieb.localeCompare(y.betrieb));
  const summe = { ohnePerson: 0, mitPerson: 0, mitPlatzhalter: 0, erstanmeldung: 0 };
  for (const b of liste) {
    summe.ohnePerson += b.ohnePerson; summe.mitPerson += b.mitPerson; summe.mitPlatzhalter += b.mitPlatzhalter;
    summe.erstanmeldung += b.erstanmeldung;
  }
  return { stand: new Date(jetzt).toISOString(), summe, ausgenommen, betriebe: liste };
}
