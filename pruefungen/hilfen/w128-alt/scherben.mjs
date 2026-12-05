/* REFERENZKOPIE (W134), eingefroren, nicht ändern. Quelle: server/lib/scherben.mjs aus origin/acc45/steuerung-archiv, Commit af324ec0 (Stand vor W128/W131).
   Nur für pruefungen/w131-alt-neu.test.js (Vergleich alt gegen neu). Importe auf server/lib umgebogen; scherben.mjs ebenfalls als Kopie, weil W128/W131 es geändert haben. */
/* ==========================================================================
   SCHERBEN

   Der ganze Betrieb lag in einem Blob. Der Client lud alles, rechnete lokal
   und schrieb alles zurück — jede einzelne Schichtzuweisung übertrug den
   gesamten Betrieb, alle 1,2 Sekunden getaktet. Und weil der Konfliktschutz
   über einen ETag auf das Ganze lief, kollidierten zwei Planer auch dann,
   wenn sie an verschiedenen Monaten arbeiteten. Einer machte seine Arbeit
   neu — bei einer Anwendung, deren Kern die gemeinsame Monatsplanung ist,
   traf das den Normalfall.

   Was hier passiert: Der Bestand wird beim Schreiben in Stücke zerlegt und
   beim Lesen wieder zusammengesetzt. Für die Oberfläche ändert sich nichts;
   sie bekommt und schickt weiterhin einen vollständigen Bestand.

   Zerlegt wird nach Monat, und nur das, was mit der Zeit wächst:

     abweichungen   personId|JJJJ-MM-TT → Dienstart      (der eigentliche Plan)
     erfassung      personId|JJJJ-MM-TT → Zeiten
     einstempeln    personId|JJJJ-MM-TT → Stempelungen

   Bei hundert Beschäftigten sind das je Jahr rund hunderttausend Einträge —
   über neunzig Prozent des Wachstums. Alles andere (Personal, Einheiten,
   Dienstarten, Regelwerk) ist durch die Betriebsgröße begrenzt, nicht durch
   die Zeit, und bleibt im Kern.

   Der Gewinn ist zweifach: Geschrieben wird nur, was sich geändert hat, und
   zwei Planer in verschiedenen Monaten stören einander nicht mehr.
   ========================================================================== */

import { createHash } from "node:crypto";

/** Felder, die je Monat abgelegt werden. Alle tragen Schlüssel der
    Form "personId|JJJJ-MM-TT". */
export const MONATSFELDER = ["abweichungen", "erfassung", "einstempeln", "istEingefroren", "entwurfAbweichungen"];
/** Erst mit dem Monatsabschluss entstanden (WP-16, Review H1: das eingefrorene Ist je Person und Tag).
    Ein Betrieb ohne dieses Feld bekommt es beim Zusammensetzen nur, wenn eine Scherbe Einträge trägt.
    entwurfAbweichungen (P18-2, WP-23 Option C): Entwurfszellen je Person und Tag, nur über Serverwege
    (server/lib/entwurfsmodell.mjs); als spätes Feld ändert es weder Abdruck noch Form eines Bestands ohne Entwurf. */
const SPAETE_FELDER = new Set(["istEingefroren", "entwurfAbweichungen"]);

/* Ziffer 0–9 (wie \d ohne u-Flag) und Bindestrich, über den Zeichencode. */
const ziffer = (c) => c >= 48 && c <= 57;

/** Aus "p3|2026-08-14" den Monat "2026-08" holen (null ohne erkennbares Datum).
    WP-48.6: ohne split/RegExp, gleichwertig zu
      teil = String(s).split("|")[1] || "";  /^\d{4}-\d{2}/.test(teil) ? teil.slice(0, 7) : null
    Die sieben geprüften Zeichen (Ziffern, Bindestrich) enthalten nie „|“ — sie liegen also ganz im Teil
    nach dem ersten Strich (pruefungen/wp48-6-kette.test.js vergleicht beide Fassungen). */
export function monatVon(schluessel) {
  const s = String(schluessel);
  const i = s.indexOf("|");
  if (i < 0 || s.length < i + 8) return null;
  const c = (n) => s.charCodeAt(i + 1 + n);
  return ziffer(c(0)) && ziffer(c(1)) && ziffer(c(2)) && ziffer(c(3)) && c(4) === 45 && ziffer(c(5)) && ziffer(c(6))
    ? s.slice(i + 1, i + 8) : null;
}

export const scherbenSchluessel = (raum, mandantId, monat) =>
  `scherbe:${raum}:${mandantId}:${monat}`;
export const kernSchluessel = (raum) => `kern:${raum}`;

/**
 * Zerlegt einen vollständigen Bestand.
 *
 * scherben ist eine Map von Monat auf
 * { mandantId, monat, felder: { abweichungen, erfassung, einstempeln } }
 *
 * @returns {{kern: object, scherben: Map<string, object>}}
 */
export function zerlegen(bestand) {
  const scherben = new Map();
  if (!bestand || !Array.isArray(bestand.mandanten))
    return { kern: bestand, scherben };

  const kern = {
    ...bestand,
    mandanten: bestand.mandanten.map((m) => {
      if (!m || typeof m !== "object") return m;
      const rest = { ...m };
      for (const feld of MONATSFELDER) {
        const inhalt = m[feld];
        if (!inhalt || typeof inhalt !== "object") continue;
        /* Im Kern bleibt ein leeres Objekt stehen, damit die Oberfläche
           beim Zusammensetzen nichts vermisst — und damit sichtbar bleibt,
           dass das Feld existiert. */
        rest[feld] = {};
        for (const [k, v] of Object.entries(inhalt)) {
          const monat = monatVon(k);
          if (!monat) {
            /* Ein Schlüssel ohne erkennbares Datum bleibt im Kern. Lieber
               eine unerwartete Form mitschleppen als sie verlieren. */
            rest[feld][k] = v;
            continue;
          }
          const id = `${m.id}::${monat}`;
          if (!scherben.has(id)) {
            scherben.set(id, { mandantId: m.id, monat,
              felder: Object.fromEntries(MONATSFELDER.map((f) => [f, {}])) });
          }
          scherben.get(id).felder[feld][k] = v;
        }
      }
      return rest;
    }),
  };
  return { kern, scherben };
}

/**
 * Nur die Kennungen „betriebId::JJJJ-MM“ der Scherben, die zerlegen(bestand) bilden würde — ohne Kern und
 * Inhalte zu bauen (WP-48.6). Dieselbe Zuordnung wie zerlegen: gleiche Betriebe, Felder und Schlüssel.
 * @returns {Set<string>}
 */
export function scherbenKennungen(bestand) {
  const ids = new Set();
  if (!bestand || !Array.isArray(bestand.mandanten)) return ids;
  for (const m of bestand.mandanten) {
    if (!m || typeof m !== "object") continue;
    for (const feld of MONATSFELDER) {
      const inhalt = m[feld];
      if (!inhalt || typeof inhalt !== "object") continue;
      for (const k of Object.keys(inhalt)) {
        const monat = monatVon(k);
        if (monat) ids.add(`${m.id}::${monat}`);
      }
    }
  }
  return ids;
}

/**
 * Tragen zwei Scherben denselben Abdrucktext (abdruckText) — geprüft ohne ihn zu bauen? true nur, wenn je
 * Monatsfeld dieselben Schlüssel stehen und jeder Wert DASSELBE Objekt bzw. derselbe einfache Wert ist (===).
 * Dann sind sortierte Schlüssel und JSON-Texte gleich, also auch der Abdruck. false heißt „nicht bewiesen“
 * (der Aufrufer rechnet den Abdruck dann wie bisher). WP-48.6.
 */
export function gleicheEintraege(a, b) {
  if (!a || !b) return false;
  const fa = a.felder || {}, fb = b.felder || {};
  for (const feld of MONATSFELDER) {
    const x = fa[feld] || {}, y = fb[feld] || {};
    if (x === y) continue;
    const kx = Object.keys(x);
    if (kx.length !== Object.keys(y).length) return false;
    for (const k of kx) {
      if (!Object.prototype.hasOwnProperty.call(y, k) || x[k] !== y[k]) return false;
    }
  }
  return true;
}

/**
 * Setzt Kern und Scherben wieder zu einem vollständigen Bestand zusammen.
 * Die Oberfläche bekommt genau das, was sie vorher auch bekam.
 */
export function zusammensetzen(kern, scherbenListe) {
  if (!kern || !Array.isArray(kern.mandanten)) return kern;

  /* Nach Betrieb bündeln, damit je Mandant nur einmal gearbeitet wird. */
  const jeMandant = new Map();
  for (const s of scherbenListe || []) {
    if (!s || !s.mandantId) continue;
    if (!jeMandant.has(s.mandantId)) jeMandant.set(s.mandantId, []);
    jeMandant.get(s.mandantId).push(s);
  }

  return {
    ...kern,
    mandanten: kern.mandanten.map((m) => {
      if (!m || typeof m !== "object") return m;
      const meine = jeMandant.get(m.id);
      if (!meine || !meine.length) return m;
      const zusammen = { ...m };
      for (const feld of MONATSFELDER) {
        if (SPAETE_FELDER.has(feld) && !(feld in m)
          && !meine.some((s) => s.felder && s.felder[feld] && Object.keys(s.felder[feld]).length)) continue;
        const ziel = { ...(m[feld] || {}) };
        for (const s of meine) Object.assign(ziel, (s.felder || {})[feld] || {});
        zusammen[feld] = ziel;
      }
      return zusammen;
    }),
  };
}

/**
 * Fingerabdruck einer Scherbe. Wird zum Erkennen von Änderungen benutzt —
 * eine Scherbe, deren Abdruck gleich bleibt, wird nicht geschrieben.
 *
 * Seit WP-48.2 ein SHA-256-Präfix (32 Hex-Zeichen) über den stabil
 * sortierten Text (abdruckText). Vorher war der Abdruck der Text selbst
 * („bewusst kein Hash") — damit war jeder Standvermerk so groß wie der
 * Bestand, bis zu zehn davon lagen auf der Platte, und das Journal jedes
 * Schreibvorgangs trug ihn noch einmal (docs/acc45/WP48-TEILSPEICHERUNG.md
 * 1.2: 14 MB je Vermerk bei 150 Personen × 12 Monaten). Alte Vermerke mit
 * Text übersetzt abdruckNormal in denselben Hash.
 */
export function abdruck(scherbe) {
  if (!scherbe) return "";
  return praefix(abdruckText(scherbe));
}

/** Der Abdruck des Kerns: SHA-256-Präfix seines JSON-Texts (vorher der Text selbst). */
export function kernAbdruck(kern) {
  return praefix(JSON.stringify(kern) ?? "undefined");
}

const praefix = (text) => createHash("sha256").update(text).digest("hex").slice(0, 32);
const ABDRUCK_FORM = /^[0-9a-f]{32}$/;

/**
 * Ein Abdruck aus einem gespeicherten Standvermerk in der heutigen Form —
 * oder null, wenn er sich nicht sicher deuten lässt.
 *
 * - 32 Hex-Zeichen: schon ein Hash.
 * - Ein Text, wie ihn der Server vor WP-48.2 schrieb: Scherbe
 *   („abweichungen:…", siehe abdruckText) oder Kern (JSON eines Objekts,
 *   „{…"). Er wird gehasht — derselbe Inhalt ergibt denselben Hash wie
 *   abdruck/kernAbdruck heute, der Vergleich bleibt also gültig.
 * - Alles andere: null. Der Aufrufer behandelt den ganzen Vermerk dann wie
 *   einen fehlenden (fail-closed: Konflikt statt Abgleich, bzw. Neuberechnung
 *   aus dem, was auf der Platte liegt).
 * @returns {string|null}
 */
export function abdruckNormal(wert) {
  if (typeof wert !== "string") return null;
  if (ABDRUCK_FORM.test(wert)) return wert;
  if (wert.startsWith("{")) return praefix(wert);
  if (wert.startsWith(`${MONATSFELDER[0]}:`)) {
    /* Ein Text aus der Zeit zwischen WP-16 und WP-48 trägt das späte Feld auch leer;
       abdruckText lässt ein leeres spätes Feld weg (wie jeder Text davor). */
    const ohneLeeres = wert.replace(/\|istEingefroren:0:$/, "");
    return praefix(ohneLeeres);
  }
  return null;
}

/** Ein Schlüssel im Abdrucktext. Gewöhnliche Schlüssel („p3|2026-08-14") stehen unverändert da —
    damit bleibt der Abdruck gleich dem früherer Versionen. Einer mit Trenner (Komma, Gleichheitszeichen,
    Anführungszeichen, Zeilenumbruch, mehr als ein senkrechter Strich) oder mit führender Tilde steht als
    „~" + JSON-Text; so lässt sich der Text eindeutig zurücklesen (WP-48 Review M4: vorher konnten zwei
    verschiedene Inhalte denselben Text ergeben, z. B. der Schlüssel „a=1,b" und die zwei Schlüssel „a", „b"). */
function schluesselText(k) {
  const sicher = !/[,="\r\n]/.test(k) && !k.startsWith("~") && k.split("|").length <= 2;
  return sicher ? k : `~${JSON.stringify(k)}`;
}

/** Der stabil sortierte Text einer Scherbe — die Grundlage des Abdrucks (und der Abdruck vor WP-48.2).
    Ein spätes Feld (SPAETE_FELDER) ohne Einträge fehlt im Text: Eine Scherbe ohne dieses Feld und eine mit
    leerem Feld haben denselben Abdruck, und Vermerke vor WP-16 bleiben gültig. */
export function abdruckText(scherbe) {
  if (!scherbe) return "";
  const teile = [];
  for (const feld of MONATSFELDER) {
    const inhalt = (scherbe.felder || {})[feld] || {};
    const schluessel = Object.keys(inhalt).sort();
    if (!schluessel.length && SPAETE_FELDER.has(feld)) continue;
    teile.push(`${feld}:${schluessel.length}:`
      + schluessel.map((k) => `${schluesselText(k)}=${JSON.stringify(inhalt[k])}`).join(","));
  }
  return teile.join("|");
}

/**
 * Welche Scherben unterscheiden sich?
 *
 * Gibt die Kennungen zurück, deren Inhalt in a und b nicht übereinstimmt —
 * einschließlich derer, die nur auf einer Seite vorkommen.
 */
export function unterschiede(a, b) {
  const alle = new Set([...(a?.keys() || []), ...(b?.keys() || [])]);
  const aus = [];
  for (const id of alle) {
    if (abdruck(a?.get(id)) !== abdruck(b?.get(id))) aus.push(id);
  }
  return aus;
}

/**
 * Führt zwei Bestände zusammen, die von demselben Ausgangspunkt abzweigen.
 *
 * Der Fall, um den es geht: Zwei Planer laden denselben Stand. Einer trägt
 * im August ein, der andere im September. Bis hierher verlor einer von
 * beiden seine Arbeit, weil der ETag auf den ganzen Betrieb ging.
 *
 * Zusammengeführt wird nur, wenn sich die geänderten Scherben nicht
 * überschneiden. Berühren beide denselben Monat, bleibt es beim Konflikt —
 * dort automatisch zu mischen hieße raten, und beim Dienstplan ist Raten
 * die schlechteste aller Möglichkeiten.
 *
 * @returns {{ok: boolean, bestand?: object, streit?: Array<string>}}
 */
export function zusammenfuehrenNachMonat(basis, meins, fremdes) {
  const zBasis = zerlegen(basis);
  const zMeins = zerlegen(meins);
  const zFremd = zerlegen(fremdes);

  const meineAenderungen = new Set(unterschiede(zBasis.scherben, zMeins.scherben));
  const fremdeAenderungen = new Set(unterschiede(zBasis.scherben, zFremd.scherben));

  const streit = [...meineAenderungen].filter((id) => fremdeAenderungen.has(id));
  if (streit.length) return { ok: false, streit };

  /* Der Kern selbst darf nicht auseinandergehen — dort stehen Personal,
     Dienstarten und Regelwerk. Wer daran arbeitet, arbeitet an etwas, das
     alle betrifft; das automatisch zu mischen wäre nicht vertretbar. */
  const kernBasis = JSON.stringify(zBasis.kern);
  const kernMeins = JSON.stringify(zMeins.kern);
  const kernFremd = JSON.stringify(zFremd.kern);
  if (kernMeins !== kernBasis && kernFremd !== kernBasis)
    return { ok: false, streit: ["kern"] };

  /* Der Kern kommt von der Seite, die ihn geändert hat. */
  const kern = kernMeins !== kernBasis ? zMeins.kern : zFremd.kern;

  /* Die Scherben von beiden Seiten: jede Änderung von der Seite, die sie
     vorgenommen hat, alles Unberührte aus dem fremden Stand. */
  const zusammen = new Map(zFremd.scherben);
  for (const id of meineAenderungen) {
    const s = zMeins.scherben.get(id);
    if (s) zusammen.set(id, s);
    else zusammen.delete(id);
  }

  return { ok: true, bestand: zusammensetzen(kern, [...zusammen.values()]) };
}
