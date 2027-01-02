/* ==========================================================================
   LESEFENSTER IN DER OBERFLÄCHE (WP-48.8, docs/acc45/WP48-TEILSPEICHERUNG.md 2.5 und 7.13/7.14)

   Nur wenn der Server das Fenster anbietet (Schalter CENTRIC_BESTAND_FENSTER, Antwortfeld `fensterAngebot` bzw. `fenster`).
   Ohne Angebot ruft die Oberfläche GET /api/bestand wie bisher (ohne Parameter, Byte für Byte dieselbe Anfrage).

   Grundsatz: Keine Rechnung sieht je einen Ausschnitt. Die Oberfläche lädt erst das Arbeitsfenster (Vormonat bis zwei
   Monate voraus), dann in wenigen Bereichsabrufen den REST — genau die Monate, die der Server in `fenster.monate` als
   Monate der vollen Sicht nennt — und setzt daraus die volle Sicht zusammen. Erst diese geht an die Anwendung
   (Stundenkonto, Ausgleichszeitraum, Nachtjahr, Urlaubskonto, Exporte, Auskunft rechnen also auf derselben Historie
   wie ohne Fenster). Während des Nachladens zeigt der Ladeschirm den Fortschritt.

   Gleichwertigkeit: Alle Teile müssen denselben Stand (ETag ohne Endung) und dieselbe Epoche tragen — dann ist die
   Zusammensetzung die volle Sicht dieses Stands (pruefungen/wp48-8-lesefenster-oberflaeche.test.js vergleicht je Rolle
   Byte für Byte). Ändert sich der Stand zwischendurch, beginnt der Abruf neu; nach dem zweiten Fehlversuch, bei jeder
   unerwarteten Antwort und bei fehlenden Monaten fällt er auf GET /api/bestand ohne Fenster zurück (= Verhalten ohne
   Schalter). Lesebremse (429): Warten nach `wartet` (höchstens WARTEN_ZYKLEN-mal je Abruf, je höchstens WARTEN_MAX_S, sichtbar),
   sonst geht die 429 an lies() wie beim vollen GET (bisheriger Fehlerweg).

   Schreiben: Die Anwendung bekommt nur die vollständige Sicht. Erst nach geprüfter Vollständigkeit gilt der ETag des
   Stands ohne Endung (die Sicht ist dann dieselbe wie aus dem vollen GET); ein Ausschnitt verlässt dieses Modul nie.
   Zellen ungeladener Monate kann es deshalb nicht geben.
   ========================================================================== */

/** Wie server/lib/scherben.mjs MONATSFELDER (Gleichheit geprüft in der Prüfdatei). */
export const MONATSFELDER = Object.freeze(["abweichungen", "erfassung", "einstempeln", "istEingefroren", "entwurfAbweichungen"]);
/** Wie server/lib/lesefenster.mjs FENSTER_MAX_MONATE. */
export const FENSTER_MAX_MONATE = 120;
export const FENSTER_ETAG_ENDUNG = "-fenster";
/** Längste Wartezeit auf die Lesebremse je Abruf (Sekunden); darüber Rückfall auf den vollen Abruf. */
export const WARTEN_MAX_S = 30;
/** Höchstzahl der Wartezyklen auf die Lesebremse je Abruf. */
export const WARTEN_ZYKLEN = 3;
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Monat eines Zellschlüssels „person|JJJJ-MM-TT…“ (wie server/lib/scherben.mjs monatVon). */
export function monatVon(schluessel) {
  const s = String(schluessel);
  const i = s.indexOf("|");
  if (i < 0) return null;
  const t = s.slice(i + 1, i + 8);
  return /^\d{4}-\d{2}$/.test(t) ? t : null;
}

const zahl = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const monatAus = (n) => `${String(Math.floor(n / 12)).padStart(4, "0")}-${String((n % 12) + 1).padStart(2, "0")}`;

/** Das Arbeitsfenster zu einem Tag „JJJJ-MM-TT“: Vormonat bis zwei Monate voraus. */
export function fensterVorgabe(heute) {
  const n = zahl(String(heute).slice(0, 7));
  return { von: monatAus(n - 1), bis: monatAus(n + 2) };
}

/**
 * Die Bereiche außerhalb des Fensters, die die genannten Monate abdecken (aufsteigend, je höchstens max Monate, ohne
 * das Fenster). Ein Bereich schließt Monate ohne Einträge ein — das ist unschädlich (sie sind leer).
 * @param {string[]} monate  alle Monate der vollen Sicht
 * @param {{ von: string, bis: string }} fenster
 */
export function restBereiche(monate, fenster, max = FENSTER_MAX_MONATE) {
  const rest = [...new Set(monate)].filter((m) => m < fenster.von || m > fenster.bis).sort();
  const aus = [];
  for (const m of rest) {
    const letzter = aus[aus.length - 1];
    /* Ein Bereich überspringt das Fenster nie (davor und danach getrennt) und bleibt unter max Monaten. */
    const gleicheSeite = letzter && (letzter.bis < fenster.von) === (m < fenster.von);
    if (letzter && gleicheSeite && zahl(m) - zahl(letzter.von) + 1 <= max) letzter.bis = m;
    else aus.push({ von: m, bis: m });
  }
  return aus;
}

/** Stand aus einem ETag einer Fensterantwort (null, wenn es keiner ist). */
export function standAusFensterEtag(etag) {
  const s = String(etag ?? "");
  return s.endsWith(FENSTER_ETAG_ENDUNG) && /^\d+$/.test(s.slice(0, -FENSTER_ETAG_ENDUNG.length))
    ? s.slice(0, -FENSTER_ETAG_ENDUNG.length) : null;
}

/**
 * Setzt die Sicht aus dem Fenster und den Restbereichen zusammen. Alle Teile stammen aus demselben Stand derselben Rolle:
 * Kern und Betriebe sind gleich, nur die Monatsfelder sind verteilt. Die Reihenfolge der Schlüssel folgt der vollen
 * Sicht: Schlüssel ohne Monat zuerst (wie im Kern), dann Monat für Monat aufsteigend. Wirft bei unpassenden Teilen.
 * @param {any} fensterSicht
 * @param {any[]} restSichten
 */
export function sichtZusammensetzen(fensterSicht, restSichten) {
  if (!fensterSicht || !Array.isArray(fensterSicht.mandanten)) throw new Error("Fenster ohne Betriebe.");
  const teile = [fensterSicht, ...restSichten];
  for (const t of restSichten) {
    if (!t || !Array.isArray(t.mandanten) || t.mandanten.length !== fensterSicht.mandanten.length) throw new Error("Teile passen nicht.");
    t.mandanten.forEach((m, i) => { if ((m && m.id) !== (fensterSicht.mandanten[i] && fensterSicht.mandanten[i].id)) throw new Error("Teile passen nicht."); });
  }
  const mandanten = fensterSicht.mandanten.map((m, i) => {
    if (!m || typeof m !== "object") return m;
    const neu = { ...m };
    for (const feld of MONATSFELDER) {
      const stuecke = teile.map((t) => t.mandanten[i] && t.mandanten[i][feld]).filter((x) => x && typeof x === "object" && !Array.isArray(x));
      if (!stuecke.length) continue;
      const ohneMonat = [];
      const jeMonat = new Map();
      const gesehen = new Set();
      for (const st of stuecke) for (const k of Object.keys(st)) {
        if (gesehen.has(k)) continue;
        gesehen.add(k);
        const mo = monatVon(k);
        if (!mo) ohneMonat.push([k, st[k]]);
        else { if (!jeMonat.has(mo)) jeMonat.set(mo, []); jeMonat.get(mo).push([k, st[k]]); }
      }
      const ziel = {};
      for (const [k, v] of ohneMonat) ziel[k] = v;
      for (const mo of [...jeMonat.keys()].sort()) for (const [k, v] of jeMonat.get(mo)) ziel[k] = v;
      neu[feld] = ziel;
    }
    return neu;
  });
  return { ...fensterSicht, mandanten };
}

/** Text des Ladeschirms zum Fortschritt (vollUeberFenster → melden). */
export function fensterText(lage) {
  if (!lage) return "";
  if (lage.wartet) return `Ältere Monate werden geladen — kurze Pause (${lage.wartet} s).`;
  return `Ältere Monate werden geladen (Teil ${lage.schritt} von ${lage.von}). Konten und Auswertungen erscheinen, sobald alles da ist.`;
}

/** Kommen alle genannten Monate in den abgerufenen Bereichen vor? */
export function abgedeckt(monate, bereiche) {
  return monate.every((m) => bereiche.some((b) => m >= b.von && m <= b.bis));
}

/**
 * Lädt die volle Sicht über das Fenster.
 * @param {{ holen: (abfrage: string) => Promise<{ status: number, daten: any, ausSpeicher?: boolean, geholt?: any }>,
 *   heute: string, melden?: (lage: { schritt: number, von: number, wartet?: number } | null) => void,
 *   warten?: (ms: number) => Promise<void> }} o
 *   holen("")  = GET /api/bestand (voll); holen("von=…&bis=…") = Fensterabruf.
 * @returns {Promise<{ status: number, daten: any, ausSpeicher?: boolean, geholt?: any, ueberFenster?: boolean }>}
 *   Dieselbe Gestalt wie ein voller Abruf; mit ueberFenster: true, wenn die Sicht aus Teilen zusammengesetzt ist.
 */
export async function vollUeberFenster({ holen, heute, melden = () => {}, warten = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const voll = async () => { melden(null); return holen(""); };
  /* Lesebremse: höchstens WARTEN_ZYKLEN Wartezyklen je Abruf, jeder höchstens WARTEN_MAX_S. Danach (oder bei längerer
     Wartezeit) geht die 429 hinaus — der bisherige Fehlerweg wie beim vollen GET, kein weiterer Abruf. */
  const abruf = async (f) => {
    for (let zyklus = 0; ; zyklus += 1) {
      const r = await holen(`von=${f.von}&bis=${f.bis}`);
      if (!r || r.status !== 429) return r;
      const s = Number(r.daten && r.daten.wartet);
      if (zyklus >= WARTEN_ZYKLEN || !Number.isFinite(s) || s <= 0 || s > WARTEN_MAX_S) return r;
      melden({ schritt: -1, von: -1, wartet: s });
      await warten(s * 1000);
    }
  };
  const f0 = fensterVorgabe(heute);
  for (let versuch = 0; versuch < 2; versuch += 1) {
    const r0 = await abruf(f0);
    if (r0 && r0.status === 429) { melden(null); return r0; }
    /* Kein Fenster in der Antwort (Schalter aus, Rolle ohne Teilweg, Fehler, Speicher des Dienstarbeiters): unverändert. */
    if (r0.status === 422) return voll();
    if (r0.status !== 200 || !r0.daten || !r0.daten.fenster) return r0;
    if (r0.ausSpeicher) return voll();
    const d0 = r0.daten;
    // Nur tatsächlich gelieferte Bereiche dürfen als vollständiger Offline-Plan gelten.
    if (d0.fenster.von !== f0.von || d0.fenster.bis !== f0.bis) return voll();
    const stand = standAusFensterEtag(d0.etag);
    const monate = Array.isArray(d0.fenster.monate) ? d0.fenster.monate : null;
    if (!stand || !monate || !monate.every((m) => typeof m === "string" && MONAT.test(m))) return voll();
    const bereiche = restBereiche(monate, d0.fenster);
    const geholt = [];
    let passt = true;
    for (let i = 0; i < bereiche.length; i += 1) {
      melden({ schritt: i + 1, von: bereiche.length });
      const r = await abruf(bereiche[i]);
      if (r && (r.status === 429 || r.status === 401 || r.status === 403)) { melden(null); return r; }
      if (!r || r.status !== 200 || !r.daten || !r.daten.fenster || r.ausSpeicher) return voll();
      if (standAusFensterEtag(r.daten.etag) !== stand
        || JSON.stringify(r.daten.teile && r.daten.teile.epoche) !== JSON.stringify(d0.teile && d0.teile.epoche)) { passt = false; break; }
      // ETag und Betrieb allein unterscheiden keine Rollen oder Personen.
      // Bei einem Wechsel keine Monatsdaten in die vorherige Sicht übernehmen.
      const teil = r.daten;
      if (teil.fenster.von !== bereiche[i].von || teil.fenster.bis !== bereiche[i].bis
        || ["inhaber", "betrieb", "person", "rolle", "einheit", "demo", "schreiben"].some((k) => teil[k] !== d0[k])
        || JSON.stringify(teil.fenster.monate) !== JSON.stringify(monate)) return voll();
      geholt.push(r.daten.bestand);
    }
    if (!passt) continue;   // Stand hat sich geändert: von vorn
    if (!abgedeckt(monate, [d0.fenster, ...bereiche])) return voll();
    let bestand;
    try { bestand = sichtZusammensetzen(d0.bestand, geholt); } catch { return voll(); }
    melden(null);
    const { fenster: _f, ...rest } = d0;
    return { status: 200, ausSpeicher: false, geholt: r0.geholt, ueberFenster: true, daten: { ...rest, bestand, etag: stand } };
  }
  return voll();
}
