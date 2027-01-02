/* ==========================================================================
   AUFRÄUMEN — abgelaufene Testbetriebe löschen

   Ein selbst angelegter Testbetrieb läuft dreißig Tage. Danach weist die
   Anmeldung ab, die Daten bleiben aber liegen: Wer sich meldet, bekommt
   seinen Betrieb wieder. Nach weiteren neunzig Tagen ohne Vertrag ist das
   Interesse erloschen, und die Daten gehören gelöscht — Beschäftigtendaten
   eines Betriebs, der nie Kunde wurde, sind kein Bestand, den man aufhebt.

   Bis hierher geschah das nur von Hand über die Betreiberkonsole. Dieser
   Lauf macht es von selbst, einmal am Tag (server.mjs), und hält sich an
   drei Regeln:

   Nur, was eindeutig ein abgelaufener Testbetrieb ist. Erkannt wird ein
   Raum am Kern (kern:t-…, samt noch offenem Schreibjournal), nie an der
   Nachfassliste — die ist gekappt und nur Anzeige. Gelöscht wird
   ausschließlich mit Präfix „t-" und nur, wenn JEDER Betrieb darin
   selbstAngelegt, status „test" und ein Ablaufdatum hat, das plus
   Aufbewahrung hinter uns liegt. Ein Betrieb ohne Status, mit anderem Status
   oder in unbekannter Form hält den ganzen Raum fest; ein solcher Raum geht
   nur noch von Hand (Löschvorschau). Ein Betrieb, den jemand auf „aktiv"
   gesetzt hat, wird nie angefasst — das ist der Riegel für eine spätere
   Übernahme in einen echten Vertrag.

   Und nur, was der Server selbst so angelegt hat. Den Kern schreibt der
   Betrieb mit jedem Speichern zurück; die Vertragsfelder darin sind zwar
   geschützt (rechte.mjs), aber die zweite Quelle sind die Zugangskonten
   (konto:*): Sie entstehen ausschließlich auf dem Server, tragen
   selbstAngelegt und laeuftAb seit /starten und werden nie vom Client
   berührt. Solange es sie gibt, muss eines davon die Merkmale tragen — was
   auch immer der Kern behauptet. Gezählt wird das späteste Ablaufdatum aus
   allen Betrieben und allen Konten des Raums; ein unbrauchbares Ablaufdatum
   an einem Konto hält den Raum fest. Im Zweifel wartet der Lauf.

   Für einen Raum, der überhaupt keinen Zugangscode mehr hat, kann diese
   Bedingung nicht mehr greifen. Das wird der Normalfall, sobald die
   Zugangscodes persönlichen Konten weichen — und es kommt schon heute vor,
   wenn der Betreiber die Codes eines abgelaufenen Raums von Hand löscht; der
   Raum blieb dann für immer liegen. Dann zählt der Kern allein: Seine
   Vertragsfelder kann kein Betrieb zurückschreiben (VERTRAGSFELDER in
   rechte.mjs gehen beim Zusammenführen immer auf den gespeicherten Stand
   zurück, und ein eingeschleuster Betrieb kommt ohne sie an). Ließ sich
   dagegen nur ein einziges Konto nicht lesen, gilt kein Raum als kontenlos:
   „nicht lesbar" darf nie zu „ist nicht da" werden.

   Persönliche Accounts sind hier keine Bestätigung. Eine Mitgliedschaft
   entsteht durch eine Einladung und sagt nichts darüber, ob der Server
   diesen Raum als Testbetrieb angelegt hat.

   Eine Ausnahme, und die schreibt nur der Server selbst: Bevor ein
   bestätigter Raum gelöscht wird, setzt der Lauf die Marke loeschung:<raum>.
   Bricht die Löschung danach ab — die Konten sind womöglich schon weg, der
   Kern steht noch —, gilt beim nächsten Lauf die Marke als Bestätigung.
   Sonst bliebe ein halb gelöschter Raum für immer liegen. Die Marke geht
   mit dem Kern (raumloeschung.mjs).

   Nichts stillschweigend. Jeder Lauf hinterlässt einen Vermerk in der
   Ablage (aufraeumen:letzter) und Zeilen im Protokoll: wie viele geprüft,
   welche gelöscht, was fehlschlug und warum. Ein Raum, bei dem etwas liegen
   blieb, gilt nicht als gelöscht; sein Kern steht noch, und der nächste Lauf
   versucht es erneut (siehe raumloeschung.mjs).

   Im selben Lauf werden abgelaufene Sitzungen und Zähler der Bremse
   aufgeräumt (sitzungsaufraeumen.mjs): vorsichtig, nur Eindeutiges, jede Datei
   für sich. Was es getan hat, steht im Vermerk unter `sitzungen`.

   Nie zweimal zugleich. Eine Sperre in der Ablage hält einen zweiten Lauf
   fern; nach einer Stunde gilt sie als verwaist — ein abgestürzter Prozess
   darf das Aufräumen nicht für immer blockieren.
   ========================================================================== */

import { protokoll } from "./schutz.mjs";
import { raumLoeschen } from "./raumloeschung.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";
import { sitzungenAufraeumen } from "./sitzungsaufraeumen.mjs";
import { bestandKernLesenStreng } from "./bestand.mjs";
import { tokenAufraeumen } from "./token.mjs";
import { unbestaetigteSelbstregistrierungenLoeschen } from "./accounts.mjs";
import { registrierungVortag } from "./registrierung-lage.mjs";
import { standBereinigen } from "./aenderungsstand.mjs";
import { raumFreigabe } from "./loeschbuch.mjs";

/* Laufzeit des Testbetriebs: eine Quelle für Server, Preisquelle und Oberfläche (server/lib/testbetrieb.mjs). */
import { TESTTAGE } from "./testbetrieb.mjs";
import { vermerkBereinigen } from "./fehlertext.mjs";
export { TESTTAGE };
export const AUFBEWAHRUNG_TAGE = 90;
const SPERRE = "aufraeumen:sperre";
export const LOESCHMARKE = (raum) => `loeschung:${raum}`;
const VERMERK = "aufraeumen:letzter";
const SPERRE_ALT_MS = 60 * 60 * 1000;
const TAG_MS = 86400000;
let aufraeumenLaeuft = false;

/** Ein gültiger Zeitpunkt aus laeuftAb — oder null. */
const ablaufVon = (wert) => {
  if (typeof wert !== "string" || wert === "") return null;
  const ms = new Date(wert).getTime();
  return Number.isFinite(ms) ? ms : null;
};

/** Ablauf eines selbst angelegten Betriebs in der Testphase — null für alles andere (hält den Raum fest). */
const testAblauf = (m) => (m && typeof m === "object" && !Array.isArray(m)
  && m.selbstAngelegt === true && m.status === "test" ? ablaufVon(m.laeuftAb) : null);

/**
 * Welche Räume dürfen weg? Reine Funktion, ohne Ablage.
 *
 * @param {Array<{ raum: string, kern: any }>} kerne  Raumname und Kerninhalt
 * @param {Date|number} jetzt
 * @param {{ aufbewahrungTage?: number, konten?: Array<any>,
 *   begonnen?: Iterable<string>, kontenUnvollstaendig?: boolean,
 *   vertragsraeume?: Iterable<string>, vertraegeUnvollstaendig?: boolean }} [o]
 *   konten: alle Zugangskonten (Inhalt der konto:*-Einträge). Sie sind die
 *   erste serverseitige Bestätigung.
 *   begonnen: Räume, für die der Server eine Löschung bereits begonnen hat
 *   (Marke loeschung:<raum>); für sie ersetzt die Marke die Konten.
 *   kontenUnvollstaendig: Mindestens ein konto:*-Eintrag ließ sich nicht
 *   lesen. Dann darf die Abwesenheit von Konten nichts bedeuten — der Lauf
 *   wartet lieber.
 * @returns {string[]} Raumnamen, für die alle Bedingungen erfüllt sind
 */
export function zuLoeschendeTestraeume(kerne, jetzt, { aufbewahrungTage = AUFBEWAHRUNG_TAGE, konten = [], begonnen = [], kontenUnvollstaendig = false, vertragsraeume = [], vertraegeUnvollstaendig = false } = {}) {
  const angefangen = new Set(begonnen || []);
  const mitVertrag = new Set(vertragsraeume || []);
  const t = jetzt instanceof Date ? jetzt.getTime() : Number(jetzt);
  const fristTage = Number(aufbewahrungTage);
  if (!Number.isFinite(t) || !Number.isFinite(fristTage) || fristTage < 0 || vertraegeUnvollstaendig === true) return [];
  const aus = [];
  for (const { raum, kern } of kerne || []) {
    if (typeof raum !== "string" || !raum.startsWith("t-")) continue;
    /* S-9 (04.04): Ein Raum mit hinterlegtem Vertragsdatensatz wird nie automatisch gelöscht —
       Vertragsende, Abwicklung oder Aufbewahrungsprüfung erfordern eine bewusste Betreiberprüfung. */
    if (mitVertrag.has(raum)) continue;
    /* Der Kern: JEDER Betrieb darin muss ein selbst angelegter Testbetrieb mit
       Ablaufdatum sein. Ein Betrieb ohne Status, mit anderem Status oder in
       unbekannter Form hält den Raum fest — auch ein eingeschleuster. */
    const betriebe = kern && Array.isArray(kern.mandanten) ? kern.mandanten : [];
    const kernAblaeufe = betriebe.map(testAblauf);
    if (!kernAblaeufe.length || kernAblaeufe.includes(null)) continue;
    /* Die Ablaufdaten aller Konten des Raums zählen mit, auch ohne
       Selbststart-Merkmal. Ohne Ablaufdatum sagt ein Konto nichts; ein
       unbrauchbares hält den Raum fest. */
    const kontoAblaeufe = (konten || []).filter((k) => k && k.bestand === raum
      && k.laeuftAb !== undefined && k.laeuftAb !== null && k.laeuftAb !== "").map((k) => ablaufVon(k.laeuftAb));
    if (kontoAblaeufe.includes(null)) continue;
    /* Die Konten: mindestens eines des Raums muss die Selbststart-Merkmale
       tragen, die nur /starten schreibt. */
    const eigene = (konten || []).filter((k) => k && k.bestand === raum
      && k.selbstAngelegt === true && ablaufVon(k.laeuftAb) !== null);
    /* Dritte Bestätigung, für die Zeit nach der Umstellung auf persönliche
       Konten: Ein Raum, für den es überhaupt keinen Zugangscode mehr gibt,
       kann seine Bestätigung nicht aus Konten beziehen — sonst bliebe jeder
       migrierte Testbetrieb für immer liegen, und derselbe Fall entsteht schon
       heute, wenn der Betreiber die Codes eines abgelaufenen Raums von Hand
       löscht.
       Dann zählt der Kern. Dessen Vertragsfelder kann kein Betrieb
       zurückschreiben: status, laeuftAb und selbstAngelegt gehen beim
       Zusammenführen immer auf den gespeicherten Stand zurück, und ein
       eingeschleuster Betrieb kommt ohne sie an (VERTRAGSFELDER in
       rechte.mjs). Geschrieben werden sie nur von /starten und vom Betreiber.
       Solange noch irgendein Zugangscode dieses Raums existiert, bleibt die
       strengere alte Regel: Einer von ihnen muss die Merkmale tragen.
       Und ließ sich nur eines der Konten nicht lesen, gilt kein Raum als
       kontenlos — „nicht lesbar" darf nie zu „ist nicht da" werden. */
    const nochCodes = (konten || []).some((k) => k && k.bestand === raum);
    const ohneCodes = !nochCodes && !kontenUnvollstaendig;
    if (!eigene.length && !angefangen.has(raum) && !ohneCodes) continue;
    const ablauf = Math.max(...kernAblaeufe, ...kontoAblaeufe);
    if (t >= ablauf + fristTage * TAG_MS) aus.push(raum);
  }
  return aus;
}

/**
 * Alle Zugangskonten — die erste serverseitige Bestätigung je Raum.
 *
 * Das Präfix heißt konto: mit Doppelpunkt. Ohne ihn lägen auch die
 * Kennungszeiger persönlicher Accounts (kontoId:) in dieser Liste.
 *
 * `unvollstaendig` sagt, ob mindestens eines nicht lesbar war. Die
 * Kandidatenwahl darf aus „keine Konten gefunden" nur dann etwas folgern,
 * wenn wirklich alle gelesen wurden.
 * @returns {Promise<{ konten: Array<any>, unvollstaendig: boolean }>}
 */
async function kontenLesen(store, fehler) {
  const aus = [];
  let unvollstaendig = false;
  const { blobs } = await store.list({ prefix: "konto:" });
  for (const b of blobs) {
    try {
      const k = await store.get(b.key, { type: "json" });
      if (k) aus.push(k);
    } catch (e) {
      /* Ein unlesbares Konto ist ein Fehler des Laufs, kein stilles Nichts —
         ohne die Kennung; der Schlüssel ist eine Prüfsumme. */
      unvollstaendig = true;
      fehler.push({ raum: null, grund: `Konto nicht lesbar: ${String(e && e.message || e).slice(0, 120)}` });
    }
  }
  /* Auch der alte Sammelblob (konten.mjs): Ein Code darin ist ein Code. */
  try {
    aus.push(...Object.values((await store.get("konten", { type: "json" })) || {}).filter(Boolean));
  } catch (e) {
    unvollstaendig = true;
    fehler.push({ raum: null, grund: `Sammelblob nicht lesbar: ${String(e && e.message || e).slice(0, 120)}` });
  }
  return { konten: aus, unvollstaendig };
}

/**
 * Alle Räume, für die unter `vertrag:<raum>:<mandantId>` ein Vertragsdatensatz existiert (S-9, fail-closed).
 * @returns {Promise<{ vertragsraeume: Set<string>, unvollstaendig: boolean }>}
 */
async function vertragsraeumeLesen(store, fehler) {
  const vertragsraeume = new Set();
  try {
    const { blobs } = await store.list({ prefix: "vertrag:" });
    for (const b of blobs || []) {
      const key = b && typeof b.key === "string" ? b.key : "";
      if (!key.startsWith("vertrag:")) continue;
      const raum = key.slice("vertrag:".length).split(":")[0];
      if (raum) vertragsraeume.add(raum);
    }
    return { vertragsraeume, unvollstaendig: false };
  } catch (e) {
    fehler.push({ raum: null, grund: `Vertragsliste nicht lesbar: ${String(e && e.message || e).slice(0, 120)}` });
    return { vertragsraeume, unvollstaendig: true };
  }
}

/**
 * Ein Lauf. Wirft nie — jedes Ergebnis steht im Rückgabewert und im Vermerk.
 *
 * @param {object} store      Store „centric"
 * @param {object} sitzungen  Store „centric-sitzungen"
 * @param {{ jetzt?: Date|number, aufbewahrungTage?: number, abbruch?: () => boolean, kiBereinigen?: (raum: string) => Promise<any> }} [o]
 */
export async function testbetriebeAufraeumen(store, sitzungen, { jetzt = new Date(), aufbewahrungTage = AUFBEWAHRUNG_TAGE, abbruch = () => false, kiBereinigen = undefined } = {}) {
  const t = jetzt instanceof Date ? jetzt.getTime() : Number(jetzt);
  if (!Number.isFinite(t)) {
    return { zeit: "", geprueft: 0, geloescht: [], fehler: [{ raum: null, grund: "Ungültiger Zeitstempel" }], uebersprungen: true };
  }
  /** @type {{zeit: string, geprueft: number, geloescht: string[], fehler: any[],
   *   uebersprungen: boolean, abgebrochen?: boolean, sitzungen?: any, token?: number, unbestaetigt?: number, registrierung?: any, aenderungsstand?: any, einrichtungszugriff?: any}} */
  const vermerk = { zeit: new Date(t).toISOString(), geprueft: 0, geloescht: [], fehler: [],
    uebersprungen: false };

  /* Prozessinterne Doppel-Start-Sperre synchron vor dem ersten await (verhindert TOCTOU-Rennen). */
  if (aufraeumenLaeuft) {
    vermerk.uebersprungen = true;
    return vermerk;
  }
  aufraeumenLaeuft = true;

  /* Sperre: steht eine frische, läuft schon einer. */
  try {
    const sperre = await store.get(SPERRE, { type: "json" }).catch(() => null);
    if (sperre && Number.isFinite(sperre.seit) && t - sperre.seit < SPERRE_ALT_MS) {
      aufraeumenLaeuft = false;
      vermerk.uebersprungen = true;
      return vermerk;
    }
    if (!sperre && typeof store.setJSONWennNeu === "function") {
      const belegt = await store.setJSONWennNeu(SPERRE, { seit: t });
      if (!belegt) {
        aufraeumenLaeuft = false;
        vermerk.uebersprungen = true;
        return vermerk;
      }
    } else {
      await store.setJSON(SPERRE, { seit: t });
    }
  } catch (e) {
    aufraeumenLaeuft = false;
    vermerk.fehler.push({ raum: null, grund: `Sperre: ${String(e && e.message || e).slice(0, 120)}` });
    await vermerkSchreiben(store, vermerk);
    return vermerk;
  }

  try {
    /* Kandidaten nur aus den Kernen der Testräume. Ein Kern, der da ist,
       sich aber nicht lesen lässt, ist ein Fehler dieses Laufs — nicht ein
       Raum, den es nicht gibt. Er wird nicht gelöscht und nicht vergessen. */
    const kerne = [];
    const { blobs } = await store.list({ prefix: "kern:t-" });
    for (const b of blobs) {
      const raum = b.key.slice("kern:".length);
      vermerk.geprueft++;
      let kern;
      /* Streng und samt offenem Schreibjournal: Nach einem Abbruch steht der neue Stand (etwa ein weiterer,
         aktiver Betrieb) womöglich erst dort. */
      try { kern = (await bestandKernLesenStreng(store, raum))?.bestand; }
      catch (e) {
        const grund = `Kern nicht lesbar: ${String(e && e.message || e).slice(0, 120)}`;
        vermerk.fehler.push({ raum, grund });
        await protokoll("loeschlauf", "system", "fehler", `${raum}: ${grund}`);
        continue;
      }
      if (kern) kerne.push({ raum, kern });
    }
    const { konten, unvollstaendig } = await kontenLesen(store, vermerk.fehler);
    const { vertragsraeume, unvollstaendig: vertraegeUnvollstaendig } = await vertragsraeumeLesen(store, vermerk.fehler);
    const begonnen = (await store.list({ prefix: "loeschung:" })).blobs
      .map((b) => b.key.slice("loeschung:".length));

    for (const raum of zuLoeschendeTestraeume(kerne, t, { aufbewahrungTage, konten, begonnen,
      kontenUnvollstaendig: unvollstaendig, vertragsraeume, vertraegeUnvollstaendig })) {
      if (abbruch()) { vermerk.abgebrochen = true; break; }
      let ergebnis;
      try {
        /* W20: Vor jeder löschenden Verarbeitung die Löschbuch-Raumsperre prüfen (fail-closed überspringen). */
        const freigabe = await raumFreigabe(store, raum, { ms: t });
        if (freigabe.frei === false) {
          const grund = `Löschbuch-Raumsperre (${freigabe.grund}) — übersprungen`;
          vermerk.fehler.push({ raum, grund });
          await protokoll("loeschlauf", "system", "fehler", `${raum}: ${grund}`);
          continue;
        }
        /* Erst die Marke, dann löschen — sonst wäre ein Teilabbruch nach
           den Konten beim nächsten Lauf nicht mehr als Löschung erkennbar. */
        await store.setJSON(LOESCHMARKE(raum), { begonnen: new Date(t).toISOString() });
        /* Unter der Sperre des Raums (raumsperre.mjs): Ein Schreiber, der
           gerade mitten in seiner Folge steckt, legte sonst nach dem Löschen
           wieder Scherben und Standvermerke ab — Waisen ohne Kern, die kein
           späterer Lauf mehr findet, weil er Räume an ihrem Kern erkennt. */
        ergebnis = await unterRaumsperre(raum, () => raumLoeschen(
          store,
          sitzungen,
          raum,
          typeof kiBereinigen === "function" ? { kiBereinigen } : undefined,
        ));
      }
      catch (e) { ergebnis = { raum, geloescht: 0, vollstaendig: false,
        fehler: [{ schluessel: "?", grund: String(e && e.message || e).slice(0, 160) }] }; }
      if (ergebnis.vollstaendig) {
        vermerk.geloescht.push(raum);
        await protokoll("loeschlauf", "system", "erfolg", `${raum}: ${ergebnis.geloescht} Einträge`);
      } else {
        const grund = ergebnis.fehler.map((f) => `${f.schluessel}: ${f.grund}`).join("; ").slice(0, 300);
        vermerk.fehler.push({ raum, grund });
        await protokoll("loeschlauf", "system", "fehler", `${raum}: ${grund}`);
      }
    }
  } catch (e) {
    vermerk.fehler.push({ raum: null, grund: String(e && e.message || e).slice(0, 160) });
    await protokoll("loeschlauf", "system", "fehler", vermerk.fehler[vermerk.fehler.length - 1].grund);
  } finally {
    /* Sitzungen und Bremszähler: unabhängig von den Testbetrieben und auch dann,
       wenn dort etwas schiefging. Der Aufräumer wirft nie; der Vermerk nennt,
       was er gelöscht und was er bewusst liegen gelassen hat. */
    try {
      vermerk.sitzungen = await sitzungenAufraeumen({ jetzt: t });
      const n = Object.values(vermerk.sitzungen.geloescht).reduce((a, b) => a + b, 0);
      if (n > 0) await protokoll("loeschlauf", "system", "erfolg", `Sitzungen und Zähler: ${n} Dateien entfernt`);
    } catch (e) {
      vermerk.fehler.push({ raum: null, grund: `Sitzungen: ${String(e && e.message || e).slice(0, 120)}` });
    }
    /* W6e (Bedingung 2): unbestätigte Selbstregistrierungen nach der Frist (accounts.mjs) — VOR den Token, damit deren
       abgelaufene Token im selben Lauf mitgehen. Protokoll nur die Anzahl, keine Adresse, keine Kennung. */
    try {
      const u = await unbestaetigteSelbstregistrierungenLoeschen(store, { jetzt: () => t });
      vermerk.unbestaetigt = u.geloescht;
      if (u.geloescht > 0) await protokoll("loeschlauf", "system", "erfolg",
        `${u.geloescht} unbestätigte Selbstregistrierung(en) gelöscht`);
      if (u.fehler) vermerk.fehler.push({ raum: null, grund: `Unbestätigte Konten: ${u.fehler} nicht geprüft/gelöscht` });
    } catch (e) {
      vermerk.fehler.push({ raum: null, grund: `Unbestätigte Konten: ${String(e && e.message || e).slice(0, 120)}` });
    }
    /* W6d R3: abgelaufene Token (Bestätigung, Einladung, Rücksetzen, Einrichten) samt Code- und Sperrvermerken —
       nur, was laut `bis` abgelaufen ist; ein abgelaufener Eintrag lässt ohnehin niemanden herein. Ohne diesen
       Aufruf wuchs die Ablage mit jeder Registrierung. */
    try {
      vermerk.token = await tokenAufraeumen(store, { jetzt: () => t });
      if (vermerk.token > 0) await protokoll("loeschlauf", "system", "erfolg", `Token: ${vermerk.token} abgelaufene entfernt`);
    } catch (e) {
      vermerk.fehler.push({ raum: null, grund: `Token: ${String(e && e.message || e).slice(0, 120)}` });
    }
    /* W6f: Überwachung der öffentlichen Registrierung — Zahlen des Vortags (nur Zahlen, keine Kennung) in den Vermerk,
       bei einer Warnung eine Zeile ins Protokoll (registrierung-lage.mjs). Zählt nur, löscht nichts. */
    try {
      vermerk.registrierung = await registrierungVortag(store, t);
    } catch (e) {
      vermerk.fehler.push({ raum: null, grund: `Registrierungslage: ${String(e && e.message || e).slice(0, 120)}` });
    }
    /* WP-I24: Abgelaufene (älter als 60 Tage) und unlesbare „Seit-letztem-Besuch“-Stände der Änderungsübersicht
       (aenderungsstand:…, aenderungsstand.mjs). Protokoll nur die Anzahl; ein Lesefehler löscht nie. */
    try {
      const b = await standBereinigen(store, null, t);
      vermerk.aenderungsstand = { geloescht: b.geloescht, fehler: b.fehler };
      if (b.geloescht > 0) await protokoll("loeschlauf", "system", "erfolg", `Änderungsstände: ${b.geloescht} abgelaufene entfernt`);
      if (b.fehler) vermerk.fehler.push({ raum: null, grund: `Änderungsstände: ${b.fehler} nicht geprüft/gelöscht` });
    } catch (e) {
      vermerk.fehler.push({ raum: null, grund: `Änderungsstände: ${String(e && e.message || e).slice(0, 120)}` });
    }
    /* W20/P12: 30-Tage-Aufbewahrungsprüfung für beendete Vorgänge & offene Entwürfe (7d-Erinnerung; Vorschaumodus solange LOESCHWIRKUNG_FREIGEGEBEN=false). */
    try {
      const { einrichtungsAufbewahrungPruefen } = await import("../funktionen/einrichtungszugriff.mjs");
      const ez = await einrichtungsAufbewahrungPruefen(store, { ms: t });
      vermerk.einrichtungszugriff = {
        modus: ez.modus,
        loeschwirkungFreigegeben: ez.loeschwirkungFreigegeben,
        geprueft: ez.geprueft,
        kandidaten: ez.kandidaten.length,
        offeneKandidaten: Array.isArray(ez.offeneKandidaten) ? ez.offeneKandidaten.length : 0,
        erinnerungen: Array.isArray(ez.erinnerungen) ? ez.erinnerungen.length : 0,
        geloescht: ez.geloescht,
      };
      if (ez.geloescht > 0) await protokoll("loeschlauf", "system", "erfolg", `Einrichtungszugriffe: ${ez.geloescht} bereinigt`);
      else if (ez.kandidaten.length > 0) await protokoll("loeschlauf", "system", "vorschau", `Einrichtungszugriffe: ${ez.kandidaten.length} Kandidaten zur Bereinigung (${ez.modus})`);
      if (vermerk.einrichtungszugriff.erinnerungen > 0) {
        await protokoll("loeschlauf", "system", "vorschau", `Einrichtungsentwürfe: ${vermerk.einrichtungszugriff.erinnerungen} 7-Tage-Erinnerung(en) vorgemerkt`);
      }
    } catch (e) {
      vermerk.fehler.push({ raum: null, grund: `Einrichtungszugriffe: ${String(e && e.message || e).slice(0, 120)}` });
    }
    await vermerkSchreiben(store, vermerk);
    await store.delete(SPERRE).catch(() => {});
    aufraeumenLaeuft = false;
  }
  return vermerk;
}

async function vermerkSchreiben(store, vermerk) {
  try { await store.setJSON(VERMERK, vermerkBereinigen(vermerk)); } catch { /* der Lauf darf daran nicht scheitern */ }   // I13: Fehlertexte ohne Inhaltsausschnitt
}

/** Der letzte Vermerk — für Konsole und Betriebslage. */
export async function letzterLauf(store) {
  return store.get(VERMERK, { type: "json" }).catch(() => null);
}
