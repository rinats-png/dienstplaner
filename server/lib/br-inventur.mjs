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
import { betriebstag } from "./betriebszeit.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ohnePerson = (p) => p === null || p === undefined || (typeof p === "string" && p.trim() === "");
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
 * Die heute geltende Einheit einer Person (W213, Opus 6): die Zugehörigkeit mit dem jüngsten `ab` bis heute zählt (künftige noch nicht); nennt
 * der jüngste Beginn mehrere Einheiten, ist die Zuordnung mehrdeutig. Ohne Zugehörigkeit gilt `bereich`.
 * @param {any} p @param {string} tag @returns {{ einheiten: string[] }}
 */
function aktuelleEinheiten(p, tag) {
  const z = liste(p.zugehoerigkeit).filter((x) => istObjekt(x) && x.einheitId !== undefined && x.einheitId !== null && x.einheitId !== "")
    .map((x) => ({ ab: typeof x.ab === "string" && x.ab ? x.ab : "0000-01-01", einheitId: String(x.einheitId) }));
  if (!z.length) return { einheiten: p.bereich === undefined || p.bereich === null || p.bereich === "" ? [] : [String(p.bereich)] };
  const gueltig = z.filter((x) => x.ab <= tag);
  if (!gueltig.length) return { einheiten: [] };
  const neuester = gueltig.reduce((m, x) => (x.ab > m ? x.ab : m), "");
  return { einheiten: [...new Set(gueltig.filter((x) => x.ab === neuester).map((x) => x.einheitId))] };
}

/**
 * @param {Record<string, any>} konten @param {string} raum @param {{ betrieb: any, index: number }} ort @param {number} jetztMs
 */
export function vertretungInventur(konten, raum, ort, jetztMs) {
  const roh = ort.betrieb;
  const tag = betriebstag(new Date(jetztMs));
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
      /* Heute: ohne aktive Begrenzung betriebsweit, mit aktiver Begrenzung schon die Einräumung (dann ändert sich bei Aktivierung nichts mehr). */
      const heute = brGeltungServerAn() ? eingeraeumt : { umfang: "betriebsweit", felder: heuteFelder };
      const vorbereitetWirkung = vorbereitet === null ? null : wirkung(vorbereitet);
      /* Eine veraltete Vorbereitung (Einheit gelöscht, doppelt oder „ALLE“ als Einheit) ist mehrdeutig und bleibt offen. */
      const vorbereitetUngueltig = vorbereitet !== null && ["unbekannt", "mehrdeutig"].includes(brEinheitArt(roh, { gruppe: vorbereitet }));
      const abweichung = vorbereitetWirkung !== null && vorbereitetWirkung.umfang !== eingeraeumt.umfang;
      return { kennung: kurz(h), ...(String(h).startsWith("p1:") ? {} : { aelter: true }), art, vorbereitet, vorbereitetUngueltig, abweichung,
        mehrdeutig: art === "keine" || art === "unbekannt" || art === "mehrdeutig" || vorbereitetUngueltig,
        ohneBegrenzung: { umfang: "betriebsweit", felder: heuteFelder.zahlen },
        heute: { umfang: heute.umfang, felder: heute.felder.zahlen },
        nachherEingeraeumt: { umfang: eingeraeumt.umfang, felder: eingeraeumt.felder.zahlen },
        nachherVorbereitet: vorbereitetWirkung === null ? null : { umfang: vorbereitetWirkung.umfang, felder: vorbereitetWirkung.felder.zahlen },
        aenderung: unterschied(heute.felder, eingeraeumt.felder) };
    })
    .sort((a, b) => a.kennung.localeCompare(b.kennung));

  /* Personengebundene Betriebsratszugänge: die Begrenzung gilt nur ohne Person, sie bleiben unberührt. */
  const personen = new Map(liste(roh && roh.personen).filter((p) => istObjekt(p) && p.id !== undefined && p.id !== null).map((p) => [String(p.id), p]));
  const personengebunden = alle.filter(([, k]) => imBetrieb(k, raum, ort) && k.rolle === "betriebsrat" && !ohnePerson(k.person) && !k.gesperrt && k.demo !== true)
    .map(([h, k]) => {
      const p = personen.get(String(k.person));
      const z = p ? aktuelleEinheiten(p, tag) : { einheiten: [] };
      return { kennung: kurz(h), personId: String(k.person), einheit: z.einheiten.length === 1 ? z.einheiten[0] : null,
        wirkung: "unberuehrt", einheitFehlt: z.einheiten.length === 0, mehrdeutig: z.einheiten.length > 1 };
    })
    .sort((a, b) => a.kennung.localeCompare(b.kennung));

  return { begrenzungAktiv: brGeltungServerAn(), zugaenge, personengebunden,
    offen: zugaenge.filter((z) => z.mehrdeutig || z.abweichung).length + personengebunden.filter((p) => p.einheitFehlt || p.mehrdeutig).length };
}
