/* ==========================================================================
   W213 Teil 1 (N-04): INVENTUR DER GELTUNGSBEREICHE DER VERTRETUNG — lesend, ohne Wirkung
   (Betreiberentscheidung 06.12.2026, N-04; Stand F32: br-einheit.mjs, dunkler Schalter CENTRIC_BR_GELTUNG_SERVER)

   Je Betrieb: die eingeräumten Zuständigkeiten der Betriebsratszugänge ohne Person, die effektiven Zugriffsrechte HEUTE (die Sicht ohne
   serverseitige Begrenzung, unabhängig vom Schalter), mehrdeutige Zuordnungen gekennzeichnet und der Vorher-/Nachher-Vergleich dessen, was
   sich bei Aktivierung der Begrenzung änderte. Rein: nichts wird geschrieben, kein Konto und kein Bestand verändert; die Ausgabe trägt keine
   Codes, keine Prüfsummen und keine Namen (nur gekürzte Kennung, Personenkennung des personengebundenen Zugangs, Einheit, Zahlen).
   Die Aktivierung bleibt ausgeschlossen (nur nach Inventur, Rechteprüfung, Klärung, Beteiligung der MAV, Sicherheitsprüfung, Freigabe).
   ========================================================================== */
import { createHash } from "node:crypto";
import { betriebSicht, brGeltung, brGeltungFiltern, BR_BETRIEBSWEIT } from "./sicht.mjs";
import { brKontoEinheit, brEinheitArt } from "./br-einheit.mjs";
import { imBetrieb, gemeinsamerCode } from "./b3-assistent.mjs";
import { brGeltungServerAn } from "./schalter.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ohnePerson = (p) => p === null || p === undefined || p === "";
const liste = (x) => (Array.isArray(x) ? x : []);

/** Inhaltsprüfsumme eines Werts (Schlüsselreihenfolge unerheblich). */
const inhalt = (w) => createHash("sha256").update(JSON.stringify(w, (k, v) => (istObjekt(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v))).digest("hex");

/**
 * Je Feld Zahl der Einträge (Liste: Länge, Objekt: Schlüssel) und Inhaltsprüfsumme; andere Werte zählen nicht. Die Prüfsumme erkennt auch die
 * Schwärzung INNERHALB von Einträgen (Grund einer Unterschreitung, Personenkennungen in Kompetenzen, Mentor, Ausschreibungen), nicht nur Anzahlen.
 * @param {any} sicht @returns {{ zahlen: Record<string, number>, pruefsummen: Record<string, string> }}
 */
function felderZaehlen(sicht) {
  /** @type {Record<string, number>} */ const zahlen = {};
  /** @type {Record<string, string>} */ const pruefsummen = {};
  for (const [feld, wert] of Object.entries(istObjekt(sicht) ? sicht : {})) {
    if (Array.isArray(wert)) zahlen[feld] = wert.length;
    else if (istObjekt(wert)) zahlen[feld] = Object.keys(wert).length;
    else continue;
    pruefsummen[feld] = inhalt(wert);
  }
  return { zahlen, pruefsummen };
}

/** Felder mit anderem Inhalt: { feld: { vorher, nachher } } (Anzahl der Einträge; gleiche Zahlen bei anderem Inhalt sind möglich). */
function unterschied(vorher, nachher) {
  /** @type {Record<string, { vorher: number, nachher: number }>} */
  const aus = {};
  for (const feld of new Set([...Object.keys(vorher.pruefsummen), ...Object.keys(nachher.pruefsummen)]))
    if (vorher.pruefsummen[feld] !== nachher.pruefsummen[feld]) aus[feld] = { vorher: vorher.zahlen[feld] || 0, nachher: nachher.zahlen[feld] || 0 };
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
  const heuteFelder = felderZaehlen(heuteSicht(null));

  /* Die Wirkung einer Einräumung (genau wie bestandSicht): betriebsweit unverändert, sonst die Begrenzung; nie eine automatische Erweiterung. */
  const wirkung = (wert) => {
    const betriebsweit = wert === BR_BETRIEBSWEIT && brEinheitArt(roh, { gruppe: wert }) === "alle";
    const einheit = betriebsweit || wert === BR_BETRIEBSWEIT ? null : brGeltung(roh, { einheit: wert }).einheit;
    const felder = betriebsweit ? heuteFelder : felderZaehlen(brGeltungFiltern(heuteSicht(einheit), roh, einheit));
    return { umfang: betriebsweit ? "betriebsweit" : einheit ? `einheit:${einheit}` : "minimal", felder };
  };
  const zugaenge = alle.filter(([, k]) => imBetrieb(k, raum, ort) && k.rolle === "betriebsrat" && ohnePerson(k.person) && gemeinsamerCode(k, jetztMs))
    .map(([h, k]) => {
      const art = brEinheitArt(roh, k);
      const vorbereitet = brVorbereiteteEinheit(k);
      /* Die Anmeldung liest allein die Einräumung (`einheit ?? gruppe`): sie bestimmt, was bei Aktivierung wirkt. Eine vorbereitete
         Zuständigkeit wirkt erst nach einer ausdrücklichen Übernahme und steht deshalb getrennt (nachherVorbereitet). */
      const eingeraeumt = wirkung(brKontoEinheit(k));
      const vorbereitetWirkung = vorbereitet === null ? null : wirkung(vorbereitet);
      /* Eine veraltete Vorbereitung (Einheit gelöscht, doppelt oder „ALLE“ als Einheit) ist mehrdeutig und bleibt offen. */
      const vorbereitetUngueltig = vorbereitet !== null && ["unbekannt", "mehrdeutig"].includes(brEinheitArt(roh, { gruppe: vorbereitet }));
      const abweichung = vorbereitetWirkung !== null && vorbereitetWirkung.umfang !== eingeraeumt.umfang;
      return { kennung: kurz(h), ...(String(h).startsWith("p1:") ? {} : { aelter: true }), art, vorbereitet, vorbereitetUngueltig, abweichung,
        mehrdeutig: art === "keine" || art === "unbekannt" || art === "mehrdeutig" || vorbereitetUngueltig,
        heute: { umfang: "betriebsweit", felder: heuteFelder.zahlen },
        nachherEingeraeumt: { umfang: eingeraeumt.umfang, felder: eingeraeumt.felder.zahlen },
        nachherVorbereitet: vorbereitetWirkung === null ? null : { umfang: vorbereitetWirkung.umfang, felder: vorbereitetWirkung.felder.zahlen },
        aenderung: unterschied(heuteFelder, eingeraeumt.felder) };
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
    offen: zugaenge.filter((z) => z.mehrdeutig || z.abweichung).length + personengebunden.filter((p) => p.einheitFehlt).length };
}
