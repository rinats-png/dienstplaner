/* ==========================================================================
   W213 Teil 1 (N-04): INVENTUR DER GELTUNGSBEREICHE DER VERTRETUNG — lesend, ohne Wirkung
   (Betreiberentscheidung 06.12.2026, N-04; Stand F32: br-einheit.mjs, dunkler Schalter CENTRIC_BR_GELTUNG_SERVER)

   Je Betrieb: die eingeräumten Zuständigkeiten der Betriebsratszugänge ohne Person, die effektiven Zugriffsrechte HEUTE (die Sicht ohne
   serverseitige Begrenzung, unabhängig vom Schalter), mehrdeutige Zuordnungen gekennzeichnet und der Vorher-/Nachher-Vergleich dessen, was
   sich bei Aktivierung der Begrenzung änderte. Rein: nichts wird geschrieben, kein Konto und kein Bestand verändert; die Ausgabe trägt keine
   Codes, keine Prüfsummen und keine Namen (nur gekürzte Kennung, Personenkennung des personengebundenen Zugangs, Einheit, Zahlen).
   Die Aktivierung bleibt ausgeschlossen (nur nach Inventur, Rechteprüfung, Klärung, Beteiligung der MAV, Sicherheitsprüfung, Freigabe).
   ========================================================================== */
import { betriebSicht, brGeltung, brGeltungFiltern, BR_BETRIEBSWEIT } from "./sicht.mjs";
import { brKontoEinheit, brEinheitArt } from "./br-einheit.mjs";
import { imBetrieb, gemeinsamerCode } from "./b3-assistent.mjs";
import { brGeltungServerAn } from "./schalter.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ohnePerson = (p) => p === null || p === undefined || p === "";
const liste = (x) => (Array.isArray(x) ? x : []);

/** Zahl der Einträge je Feld (Liste: Länge, Objekt: Schlüssel); andere Werte zählen nicht. @param {any} sicht */
function felderZaehlen(sicht) {
  /** @type {Record<string, number>} */
  const aus = {};
  for (const [feld, wert] of Object.entries(istObjekt(sicht) ? sicht : {})) {
    if (Array.isArray(wert)) aus[feld] = wert.length;
    else if (istObjekt(wert)) aus[feld] = Object.keys(wert).length;
  }
  return aus;
}

/** Unterschiede der Zählungen (nachher minus vorher), nur Felder mit Änderung. */
function unterschied(vorher, nachher) {
  /** @type {Record<string, number>} */
  const aus = {};
  for (const feld of new Set([...Object.keys(vorher), ...Object.keys(nachher)])) {
    const d = (nachher[feld] || 0) - (vorher[feld] || 0);
    if (d !== 0) aus[feld] = d;
  }
  return aus;
}

/** Die vorbereitete (noch nicht wirksame) Zuständigkeit eines Zugangs, falls gesetzt (W213 Teil 2); sonst null. @param {any} k */
export const brVorbereiteteEinheit = (k) => (istObjekt(k) && istObjekt(k.zustaendigkeitVorbereitet)
  && typeof k.zustaendigkeitVorbereitet.einheit === "string" && k.zustaendigkeitVorbereitet.einheit ? k.zustaendigkeitVorbereitet.einheit : null);

/**
 * @param {Record<string, any>} konten @param {string} raum @param {{ betrieb: any, index: number }} ort @param {number} jetztMs
 */
export function vertretungInventur(konten, raum, ort, jetztMs) {
  const roh = ort.betrieb;
  const alle = Object.entries(istObjekt(konten) ? konten : {});
  const kurz = (h) => String(h).slice(-8);
  /* Heute: die Sicht des Betriebsrats ohne Personenbindung, ohne serverseitige Begrenzung (der Katalog sicht.mjs). */
  const heuteSicht = (einheit) => betriebSicht(roh, { rolle: "betriebsrat", person: null, einheit });
  const heuteZahlen = felderZaehlen(heuteSicht(null));

  const zugaenge = alle.filter(([, k]) => imBetrieb(k, raum, ort) && k.rolle === "betriebsrat" && ohnePerson(k.person) && gemeinsamerCode(k, jetztMs))
    .map(([h, k]) => {
      const art = brEinheitArt(roh, k);
      const vorbereitet = brVorbereiteteEinheit(k);
      /* Zukünftige Einräumung: eine vorbereitete Zuständigkeit ginge vor, sonst die gespeicherte (wie die Anmeldung, `einheit ?? gruppe`). */
      const zukunft = vorbereitet !== null ? vorbereitet : brKontoEinheit(k);
      const betriebsweit = zukunft === BR_BETRIEBSWEIT && brEinheitArt(roh, { gruppe: zukunft }) === "alle";
      const einheit = betriebsweit || zukunft === BR_BETRIEBSWEIT ? null : brGeltung(roh, { einheit: zukunft }).einheit;
      /* Nachher: genau wie bestandSicht — betriebsweit unverändert, sonst die Begrenzung; nie eine automatische Erweiterung. */
      const nachherZahlen = betriebsweit ? heuteZahlen : felderZaehlen(brGeltungFiltern(heuteSicht(einheit), roh, einheit));
      return { kennung: kurz(h), ...(String(h).startsWith("p1:") ? {} : { aelter: true }), art, vorbereitet,
        mehrdeutig: art === "keine" || art === "unbekannt" || art === "mehrdeutig",
        heute: { umfang: "betriebsweit", felder: heuteZahlen },
        nachher: { umfang: betriebsweit ? "betriebsweit" : einheit ? `einheit:${einheit}` : "minimal", felder: nachherZahlen },
        aenderung: unterschied(heuteZahlen, nachherZahlen) };
    })
    .sort((a, b) => a.kennung.localeCompare(b.kennung));

  /* Personengebundene Betriebsratszugänge: die Begrenzung gilt nur ohne Person, sie bleiben unberührt. */
  const personen = new Map(liste(roh && roh.personen).filter((p) => istObjekt(p) && p.id !== undefined && p.id !== null).map((p) => [String(p.id), p]));
  const personengebunden = alle.filter(([, k]) => imBetrieb(k, raum, ort) && k.rolle === "betriebsrat" && !ohnePerson(k.person) && !k.gesperrt && k.demo !== true)
    .map(([h, k]) => {
      const p = personen.get(String(k.person));
      const einheitId = p ? (liste(p.zugehoerigkeit).find((z) => istObjekt(z) && z.einheitId) || {}).einheitId ?? p.bereich ?? null : null;
      return { kennung: kurz(h), personId: String(k.person), einheit: einheitId === null || einheitId === undefined ? null : String(einheitId),
        wirkung: "unberuehrt", einheitFehlt: !p || einheitId === null || einheitId === undefined || einheitId === "" };
    })
    .sort((a, b) => a.kennung.localeCompare(b.kennung));

  return { begrenzungAktiv: brGeltungServerAn(), zugaenge, personengebunden,
    offen: zugaenge.filter((z) => z.mehrdeutig).length + personengebunden.filter((p) => p.einheitFehlt).length };
}
