/* ==========================================================================
   TEILSPEICHERUNG IN DER OBERFLÄCHE: BASIS, DELTA, KONFLIKTFÜHRUNG (WP-48.5)

   Entwurf: docs/acc45/WP48-TEILSPEICHERUNG.md 2.4 (Rebase) und 6.4
   (Betreiberentscheidung 2026-11-18, Option A): Ein Konflikt wird JE ZELLE
   ODER KERNFELD entschieden — „fremdes übernehmen" oder „meins setzen". Ein
   blindes „meinen ganzen Stand übernehmen" gibt es auf diesem Weg nicht.

   Diese Datei ist reine Logik ohne Netz, Uhr, Zufall und Browser. Sie wird
   von der Oberfläche erst benutzt, wenn der Server im GET die Fähigkeit
   `teile` mit passendem Format meldet (`teilwegStart`). Ohne diese Angabe —
   also immer, solange der Schalter CENTRIC_TEILSPEICHERUNG aus ist — gibt
   `teilwegStart` null zurück, und die Oberfläche bleibt beim heutigen
   Voll-PUT mit dem heutigen Konfliktfenster.

   Grundsätze:
   - Keine Rechtelogik. Was die Rolle darf, entscheidet allein der Server
     (Voll-PUT von Sicht ⊕ Δ, teilweg.mjs). Die Oberfläche schickt nur, was
     sich gegenüber ihrer Basis geändert hat. „Meins setzen" schickt nur
     Segmente, die schon im eigenen Delta standen — nie mehr.
   - Kein stiller Verlust. „Fremdes übernehmen" setzt lokal genau den Wert,
     den der Server als aktuell gemeldet hat; eigene Änderungen an ANDEREN
     Zellen/Feldern bleiben ausstehend und gehen danach hinaus.
   - Weglassen ändert nie etwas. Gelöscht wird eine Zelle nur mit
     `neu: null`. Ein Kernfeld lässt sich so nicht löschen; fehlt es lokal,
     gilt der Teilweg als nicht darstellbar (Rückfall auf den Voll-PUT).
   - Nur-Server-Felder (Stempel, eingefrorenes Ist, Monatsabschluss) gehen
     nie hinaus. Lokale Spiegel davon werden beim Delta übergangen.
   - Wiederholschutz (Auflage aus 7.2 für 48.5): Ein Delta, dessen Ausgang
     unklar ist (Netz weg nach dem Senden), wird nach einem Neuladen oder
     Sitzungswechsel nie blind wiederholt. Steht der frische Wert noch auf
     dem Erwartungswert, wird daraus eine Konfliktfrage (ABA-Schutz). In
     derselben Sitzung geht, solange etwas unklar ist, nur genau dieselbe
     Sendung mit derselben Kennung hinaus; alles andere verlangt erst ein
     frisches GET und neuAufsetzen.
   - Nach neuAufsetzen ist der lokale Stand die frische Sicht plus nur die
     eigenen ausstehenden Segmente — fremde Änderungen werden nie mit dem
     alten lokalen Stand zurückgeschrieben.
   - Epoche anders (Wiederherstellen) → kein Abgleich je Zelle, sondern
     „neu laden" mit der Liste des Ausstehenden (2.4, 409 NEU_LADEN).
   - Differenzierte Konfliktauflösung (Befund B-TW1, Betreiberentscheidung
     2026-11-30, docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md): Kernfelder aus
     MISCHBAR (Listen von Einträgen mit Kennung, heute `personen`) werden
     bei 409 je Eintrag und Eigenschaft drei-wege-zusammengeführt.
     Unabhängige Änderungen gehen ohne Frage hinaus (neue Basisversion,
     der Server prüft sie wieder); gefragt wird nur bei echtem Widerspruch,
     je Person × Eigenschaft bzw. je Person bei Löschung gegen Änderung.
     Protokoll und Server bleiben unverändert.
   ========================================================================== */

import { bestaetigtText } from "../../server/lib/pruefstand.mjs";

export const TEILWEG_FORMAT = 1;

/** Zellfelder: flache Schlüssel/Wert-Paare `Person|JJJJ-MM-TT` (wie server/lib/teilweg.mjs ZELLFELDER). */
export const ZELLFELDER = Object.freeze(["abweichungen", "erfassung"]);

/** Felder, die nur der Server schreibt und deren lokale Spiegel nie ins Delta gehen. */
export const NUR_SERVER_SPIEGEL = Object.freeze(["einstempeln", "istEingefroren", "monatsabschluss"]);

/** Felder des Betriebs, die nie Teil eines Vergleichs sind (Zustand des Reiters bzw. vom Server gezählt). */
const UEBERGEHEN = new Set(["session", "stand"]);

/** Grenzen je Anfrage, gespiegelt aus server/lib/teilweg.mjs TEILE_GRENZEN (der Gleichlauf-Test erzwingt Gleichheit;
    teilweg.mjs braucht node:crypto und lässt sich nicht in die Oberfläche bündeln). Darüber Rückfall statt 413. */
export const GRENZEN = Object.freeze({ rumpfBytes: 2 * 1024 * 1024, zellen: 5000, kernfelder: 25,
  kernfeldBytes: 1024 * 1024, zellwertBytes: 4 * 1024, tiefe: 64 });
/** Platz für Format, Epoche, Kennung und `durch` im Rumpf (großzügig; `durch` ist auf 200 Zeichen begrenzt). */
const RUMPF_HUELLE = 2048;

const bytes = (x) => new TextEncoder().encode(stabil(x)).length;

/** Iterativ: ist irgendein Wert tiefer als max verschachtelt? (wie teilweg.mjs zuTief) */
function zuTief(x, max) {
  const stapel = [[x, 0]];
  while (stapel.length) {
    const [w, d] = stapel.pop();
    if (!w || typeof w !== "object") continue;
    if (d >= max) return true;
    for (const v of Array.isArray(w) ? w : Object.values(w)) if (v && typeof v === "object") stapel.push([v, d + 1]);
  }
  return false;
}

const SCHLUESSEL = /^([^|]{1,64})\|(\d{4})-(\d{2})-(\d{2})$/;

/** Stabiles JSON (Schlüssel sortiert, undefined wie fehlend) — dieselbe Regel wie auf dem Server. */
export function stabil(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map((e) => (e === undefined ? "null" : stabil(e))).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort()
    .map((k) => `${JSON.stringify(k)}:${stabil(x[k])}`).join(",")}}`;
}

/** JSON-gleich, fehlend ≙ null (wie der Server). */
export const gleich = (a, b) => stabil(a === undefined ? null : a) === stabil(b === undefined ? null : b);

const hat = (o, k) => !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const wertIn = (o, k) => (hat(o, k) ? o[k] : null);
const zellId = (feld, k) => `z:${feld}:${k}`;
const kernId = (feld) => `k:${feld}`;

/* ------------------------------------------------------------------------ */
/* Zusammenführung je Eintrag und Eigenschaft (B-TW1)                       */

/** Kernfelder, die bei 409 je Eintrag (Kennung `id`) und Eigenschaft zusammengeführt werden. Weitere nur nach
    eigener Prüfung ihrer Semantik (offene Entscheidung E-K1, docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 9). */
export const MISCHBAR = Object.freeze(["personen"]);

/** Fortlaufende Protokolle (nur anhängen, Einträge mit Kennung). Ändern zwei Sitzungen sie gleichzeitig, gibt es keine Frage „meins oder
    fremd“: Wer „Meins“ wählte, löschte sonst den Eintrag der anderen Sitzung aus dem Betriebsprotokoll (Mehrbenutzer-Befund M2b). */
export const LOGFELDER = Object.freeze(["protokoll"]);

/* T-04 (Betriebsprotokoll im Teilweg): Das Protokoll geht NUR angehängt hinaus (`anhaengen: { protokoll: [{ id, zeit, text }] }`, neueste
   zuerst), sobald der Server die Fähigkeit `teile.anhaengen` meldet. Kein Erwartungswert, kein Konflikt: Der Server legt neue Kennungen
   vorn an, ignoriert bekannte und kappt allein am Ende der Liste. Alles andere an der Liste (Ändern, Entfernen, Umsortieren) bleibt beim
   Rückfall auf den Voll-PUT. Die Grenzen sind die des Servers (teilweg.mjs ANHANG_GRENZEN; der Gleichlauf-Test erzwingt Gleichheit). */
export const ANHANG_FELDER = Object.freeze(["protokoll"]);
export const ANHANG_GRENZEN = Object.freeze({ jeFeld: 50, eintragBytes: 8 * 1024, zeitZeichen: 64, textZeichen: 2000, behalten: 300 });
const ANHANG_EINTRAG = new Set(["id", "zeit", "text"]);
/** Längen, auf die die Oberfläche das Protokoll lokal kappt (App.jsx mUpd/bLog, aktionen/planung.js, abwesenheit-einteilungen.js). */
const KAPPUNGEN = Object.freeze([200, 300]);
const anhangId = (feld, id) => `a:${feld}:${id}`;
/** Stand des Servers plus die eigenen neuen Einträge (die, die die Basis noch nicht kannte) obenauf. */
export function logMischen(basis, meins, fremd) {
  const bekannt = new Set((Array.isArray(basis) ? basis : []).filter(objekt).map((e) => String(e.id)));
  const neuMein = meins.filter((e) => objekt(e) && !bekannt.has(String(e.id)));
  const da = new Set(fremd.filter(objekt).map((e) => String(e.id)));
  return [...neuMein.filter((e) => !da.has(String(e.id))), ...fremd].slice(0, 300);
}

/* E-K1 (CENTRIC_ANTRAG_SEGMENTWEISE) / T-05 (`personen` über 1 MB): Listenfelder, die der Server je Eintrag (Kennung) prüft und die
   Oberfläche je Eintrag schickt, sobald er die Fähigkeit `teile.eintraege` meldet. Der Erwartungswert ist der Stand genau dieses
   Eintrags (`alt`). Ist er inzwischen anders, gewinnt der Stand des Servers (409, `konflikt.eintraege`): Die eigene Änderung an diesem
   Eintrag fällt weg — eine fremde Änderung wird nie still überschrieben, auch nicht auf ausdrücklichen Wunsch dieser Oberfläche. */
export const EINTRAG_FELDER = Object.freeze(["anfragen", "personen"]);
const EINTRAG_ID = /^[A-Za-z0-9_.:-]{1,80}$/;
const EINTRAG_GRENZEN = Object.freeze({ jeFeld: 100, eintragBytes: 32 * 1024 });
const eintragId = (feld, id) => `e:${feld}:${id}`;

/** Persönliche Anzeigeeinstellungen einer Person (Teilmenge von EIGENE_PERSON und SELBST_FELDER des Servers; der
    Gleichlauftest erzwingt das). Getrennt benannt von Stammdaten; entschieden wird trotzdem nie still. */
export const PERSOENLICHE_EINSTELLUNGEN = Object.freeze(["kontrastmodus", "feldmodus", "thema", "glasIntensitaet", "dichte", "tour",
  "einfuehrung", "handbuch", "startansicht", "wenigerBewegung"]);
/** Persönliche Benachrichtigungseinstellungen (Weckruf, Hinweise): ebenfalls nur der Person selbst (SELBST_FELDER), getrennt
    von Stammdaten und Darstellung benannt. Zusammen mit PERSOENLICHE_EINSTELLUNGEN genau sicht.mjs EIGENE_EINSTELLUNGEN. */
export const PERSOENLICHE_BENACHRICHTIGUNG = Object.freeze(["weckzeit", "benachrichtigung"]);

/** Liste von Einträgen mit eindeutiger Kennung → { map, reihe } (Kennung als Zeichenkette), sonst null. */
function eintragsListe(x) {
  if (!Array.isArray(x)) return null;
  const map = new Map();
  const reihe = [];
  for (const e of x) {
    if (!objekt(e)) return null;
    const id = e.id;
    if (!((typeof id === "string" && id) || (typeof id === "number" && Number.isFinite(id)))) return null;
    const k = String(id);
    if (map.has(k)) return null;
    map.set(k, e);
    reihe.push(k);
  }
  return { map, reihe };
}

const vorsichtSchluessel = (id, prop) => `${id}\u0000${prop === null ? "*" : prop}`;

/**
 * Drei-Wege-Zusammenführung einer Liste von Einträgen mit Kennung (docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 3).
 * @param {any} alt     Basis (fehlt/null ≙ leere Liste)
 * @param {any} meins   jüngster lokaler Stand
 * @param {any} fremd   aktueller Stand des Servers
 * @param {boolean|Set<string>|{gesendet: any}} [vorsichtig]  ABA-Schutz für Einheiten, deren Ausgang unklar ist:
 *   true = jede Einheit; `{ gesendet }` = die Einheiten, die die unklare Sendung gegenüber `alt` änderte (der gesendete
 *   Feldwert; ist er nicht deutbar, gilt jede Einheit); Set = offene Fragen (Schlüssel `id\0prop` bzw. `id\0*`).
 *   Für eine vorsichtige Einheit gilt: weicht mein Wert vom fremden ab, ist es IMMER eine Frage — auch wenn mein Wert
 *   gleich der Basis ist (Rücknahme nach unklarer Sendung, Review HOCH-1) oder der fremde gleich der Basis.
 * @returns {{ unmischbar: string } | { wert: any[], fragen: Array<{ eintrag: string, prop: string|null, meins: any,
 *   fremd: any, meinsDa: boolean, fremdDa: boolean }> }}
 */
export function eintraegeMischen(alt, meins, fremd, vorsichtig = false) {
  const A = alt === undefined || alt === null ? eintragsListe([]) : eintragsListe(alt);
  const M = eintragsListe(meins), F = eintragsListe(fremd);
  if (!A || !M || !F) return { unmischbar: "form" };
  /* Eigene Umsortierung gemeinsamer Einträge ist keine Einzeländerung: nicht zusammenführbar (Frage je Kernfeld). */
  const gemA = A.reihe.filter((k) => M.map.has(k)), gemM = M.reihe.filter((k) => A.map.has(k));
  if (gemA.length !== gemM.length || gemA.some((k, i) => k !== gemM[i])) return { unmischbar: "reihenfolge" };
  const G = objekt(vorsichtig) && !(vorsichtig instanceof Set) ? eintragsListe(vorsichtig.gesendet) : null;
  const eig = (e, p) => (objekt(e) && hat(e, p) ? e[p] : undefined);
  /** Ist die Einheit vorsichtig zu behandeln? prop null = der Eintrag als Ganzes (irgendeine seiner Einheiten). */
  const vors = (id, prop) => {
    if (vorsichtig === true) return true;
    if (objekt(vorsichtig) && !(vorsichtig instanceof Set)) {
      if (!G) return true;   // gesendeter Wert nicht deutbar: alles vorsichtig
      const g = G.map.get(id), a = A.map.get(id);
      return prop === null ? !gleich(g, a) : (g === undefined) !== (a === undefined) || !gleich(eig(g, prop), eig(a, prop));
    }
    if (!(vorsichtig instanceof Set) || !vorsichtig.size) return false;
    if (vorsichtig.has(vorsichtSchluessel(id, null))) return true;
    if (prop !== null) return vorsichtig.has(vorsichtSchluessel(id, prop));
    for (const s of vorsichtig) if (s.startsWith(`${id}\u0000`)) return true;
    return false;
  };
  const ergebnis = new Map();
  const fragen = [];
  const frage = (id, m, f) => {
    fragen.push({ eintrag: id, prop: null, meins: m === undefined ? null : m, fremd: f === undefined ? null : f,
      meinsDa: m !== undefined, fremdDa: f !== undefined });
    if (m !== undefined) ergebnis.set(id, m);   // vorläufig gilt meins
  };
  for (const id of new Set([...A.reihe, ...M.reihe, ...F.reihe])) {
    const a = A.map.get(id), m = M.map.get(id), f = F.map.get(id);
    if (gleich(m, f)) { if (m !== undefined) ergebnis.set(id, m); continue; }
    const v = vors(id, null);
    /* Nur fremd geändert (auch angelegt/entfernt) — außer vorsichtig: dann kann „fremd" meine eigene, unklar gesendete
       und lokal zurückgenommene Änderung sein (HOCH-1). Beide Seiten haben den Eintrag: das entscheidet je Eigenschaft. */
    if (gleich(m, a) && !(v && (m === undefined || f === undefined))) {
      if (m === undefined || !v) { if (f !== undefined) ergebnis.set(id, f); continue; }
    }
    if (m !== undefined && f !== undefined) {
      /* Beide mit gleicher Kennung neu angelegt und verschieden: zwei verschiedene Einträge, nicht still verschmelzen. */
      if (a === undefined) { frage(id, m, f); continue; }
      const r = eigenschaftenMischen(id, a, m, f, vors);
      ergebnis.set(id, r.wert);
      fragen.push(...r.fragen);
      continue;
    }
    /* Genau eine Seite hat den Eintrag. Nur ich geändert (angelegt/entfernt) → meins, außer vorsichtig. */
    if (gleich(f, a) && !v) { if (m !== undefined) ergebnis.set(id, m); continue; }
    /* Löschung gegen Änderung (oder vorsichtig): Frage je Eintrag. */
    frage(id, m, f);
  }
  /* Reihenfolge: die des Servers; nur eigene Einträge hinter ihrem nächsten Vorgänger aus meins, sonst vorne. */
  const reihe = F.reihe.filter((k) => ergebnis.has(k));
  const platziert = new Set(reihe);
  let vorgaenger = null;
  for (const k of M.reihe) {
    if (!ergebnis.has(k)) continue;
    if (!platziert.has(k)) {
      reihe.splice(vorgaenger === null ? 0 : reihe.indexOf(vorgaenger) + 1, 0, k);
      platziert.add(k);
    }
    vorgaenger = k;
  }
  return { wert: reihe.map((k) => ergebnis.get(k)), fragen };
}

/** Beide Seiten haben den Eintrag: Drei-Wege je oberster Eigenschaft (verschachtelte Werte als Ganzes). */
function eigenschaftenMischen(id, a, m, f, vors) {
  const aus = {};
  const fragen = [];
  for (const p of new Set([...Object.keys(f), ...Object.keys(m), ...Object.keys(a)])) {
    const av = hat(a, p) ? a[p] : undefined, mv = hat(m, p) ? m[p] : undefined, fv = hat(f, p) ? f[p] : undefined;
    let nimmMeins;
    const vp = gleich(mv, fv) ? false : vors(id, p);
    if (gleich(mv, fv)) nimmMeins = hat(m, p);
    else if (gleich(mv, av) && !vp) nimmMeins = false;
    else if (gleich(fv, av) && !vp) nimmMeins = true;
    else {
      fragen.push({ eintrag: id, prop: p, meins: mv === undefined ? null : mv, fremd: fv === undefined ? null : fv,
        meinsDa: hat(m, p), fremdDa: hat(f, p) });
      nimmMeins = true;
    }
    if (nimmMeins ? hat(m, p) : hat(f, p)) aus[p] = nimmMeins ? mv : fv;
  }
  return { wert: aus, fragen };
}

/** Frage des Konfliktfensters aus einem Widerspruch von eintraegeMischen. */
export function eintragFrage(feld, q) {
  return { id: `e:${feld}:${q.eintrag}:${q.prop === null ? "*" : q.prop}`, art: "eintrag", feld, eintrag: q.eintrag,
    prop: q.prop, meins: q.meins, fremd: q.fremd, meinsDa: !!q.meinsDa, fremdDa: !!q.fremdDa };
}

/** Offene Eintragsfragen eines Felds als Vorsicht-Menge (für erneutes Mischen nach neuem GET). */
function offeneEintraege(konflikte, feld) {
  const s = new Set();
  for (const f of konflikte) if (f.art === "eintrag" && f.feld === feld) s.add(vorsichtSchluessel(f.eintrag, f.prop));
  return s;
}

/**
 * Vorgemerkte Zusammenführungen (aus einer 409-Antwort) auf den JÜNGSTEN lokalen Stand anwenden: unabhängige
 * Änderungen beider Seiten bleiben, echte Widersprüche werden Fragen. Ein Feld, das nicht zusammenführbar ist, wird
 * wie bisher eine Frage je Kernfeld. Danach ist nichts mehr vorgemerkt.
 * @returns {{ zustand: any, lokal: any }}
 */
export function mischungAnwenden(zustand, lokal) {
  const offen = Array.isArray(zustand.mischen) ? zustand.mischen : [];
  if (!offen.length) return { zustand, lokal };
  let neu = lokal;
  const fragen = new Map(zustand.konflikte.map((f) => [f.id, f]));
  const erledigt = new Set();
  for (const x of offen) {
    const meins = objekt(neu) ? neu[x.feld] : undefined;
    const r = objekt(neu) ? eintraegeMischen(x.alt, meins, x.fremd, x.vorsichtig) : { unmischbar: "kein-betrieb" };
    if ("unmischbar" in r) {
      fragen.set(kernId(x.feld), { id: kernId(x.feld), art: "kern", feld: x.feld, meins: meins === undefined ? null : meins, fremd: x.fremd });
      continue;
    }
    if (neu === lokal) neu = { ...lokal };
    neu[x.feld] = r.wert;
    for (const q of r.fragen) { const e = eintragFrage(x.feld, q); fragen.set(e.id, e); }
    /* Unklares dieses Felds ist jetzt entschieden oder als Frage sichtbar (vorsichtiges Mischen). */
    erledigt.add(kernId(x.feld));
  }
  const konflikte = [...fragen.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const wahl = Object.fromEntries(Object.entries(zustand.wahl).filter(([id]) => fragen.has(id)));
  return { lokal: neu, zustand: { ...zustand, mischen: [], konflikte, wahl, unklar: zustand.unklar.filter((id) => !erledigt.has(id)),
    phase: konflikte.length ? "konflikt" : "bereit" } };
}

/** „Fremd" für eine Eintragsfrage: gezielter Eingriff in die lokale Liste (nur dieser Eintrag bzw. diese Eigenschaft). */
function eintragFremdSetzen(liste, f, basisListe) {
  const l = Array.isArray(liste) ? liste : [];
  const i = l.findIndex((e) => objekt(e) && String(e.id) === f.eintrag);
  if (f.prop !== null) {
    if (i < 0) return l;   // lokal inzwischen entfernt: die spätere eigene Entfernung bleibt Absicht
    const e = { ...l[i] };
    if (f.fremdDa) e[f.prop] = f.fremd; else delete e[f.prop];
    return l.map((x, j) => (j === i ? e : x));
  }
  if (!f.fremdDa) return i < 0 ? l : l.filter((_, j) => j !== i);
  if (i >= 0) return l.map((x, j) => (j === i ? f.fremd : x));
  /* Wieder einfügen hinter dem nächsten Vorgänger im Serverstand (der Basis), sonst vorne. */
  const b = Array.isArray(basisListe) ? basisListe : [];
  const bi = b.findIndex((e) => objekt(e) && String(e.id) === f.eintrag);
  let pos = 0;
  for (let j = bi - 1; j >= 0; j--) {
    const k = objekt(b[j]) ? l.findIndex((e) => objekt(e) && String(e.id) === String(b[j].id)) : -1;
    if (k >= 0) { pos = k + 1; break; }
  }
  return [...l.slice(0, pos), f.fremd, ...l.slice(pos)];
}

function schluesselGueltig(k) {
  const m = typeof k === "string" ? SCHLUESSEL.exec(k) : null;
  if (!m) return false;
  const j = Number(m[2]), mo = Number(m[3]), t = Number(m[4]);
  /* Jahre 0000–0099 lehnt der Server ab (Date.UTC deutet sie als 19xx, datumGueltig in teilweg.mjs) — hier ebenso. */
  if (j < 100 || mo < 1 || mo > 12 || t < 1) return false;
  const tage = [31, (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return t <= tage;
}

/* ------------------------------------------------------------------------ */
/* Start                                                                    */

/**
 * Teilweg aus der GET-Antwort aufsetzen. null = nicht nutzen (Voll-PUT wie heute):
 * keine Fähigkeit `teile`, anderes Format, keine Epoche oder kein eigener Betrieb in der Sicht.
 * @param {any} antwort   Rumpf von GET /api/bestand ({ bestand, etag, teile? })
 * @param {string} mandantId  eigener Betrieb (aus der Sitzung)
 */
export function teilwegStart(antwort, mandantId, sitzungsRolle) {
  const t = antwort && antwort.teile;
  if (!t || t.format !== TEILWEG_FORMAT || typeof t.epoche !== "string" || !t.epoche) return null;
  if (!objekt(t.versionen)) return null;
  const m = mandantAus(antwort.bestand, mandantId);
  if (!m) return null;
  const eintraege = Array.isArray(t.eintraege) ? t.eintraege.filter((f) => EINTRAG_FELDER.includes(f)) : [];
  const anhaengen = Array.isArray(t.anhaengen) ? t.anhaengen.filter((f) => ANHANG_FELDER.includes(f)) : [];
  /* Die Rolle kommt aus dem Zugang der Oberfläche (der GET trägt keine); der Aufrufer reicht sie durch. */
  const rolle = sitzungsRolle || (antwort.bestand && antwort.bestand.session && antwort.bestand.session.rolle);
  return { format: TEILWEG_FORMAT, epoche: t.epoche, mandantId, basis: m, versionen: { ...t.versionen },
    ...(typeof rolle === "string" ? { rolle } : {}),
    phase: "bereit", unterwegs: null, unklar: [], konflikte: [], wahl: {}, mischen: [], ausstehendBeiNeuLaden: null,
    ...(eintraege.length ? { eintraege } : {}), ...(anhaengen.length ? { anhaengen } : {}) };
}

export function mandantAus(bestand, mandantId) {
  if (!bestand || !Array.isArray(bestand.mandanten)) return null;
  return bestand.mandanten.find((x) => objekt(x) && x.id === mandantId) || null;
}

/* ------------------------------------------------------------------------ */
/* Delta                                                                    */

/**
 * Was sich zwischen Basis und lokalem Stand des eigenen Betriebs geändert hat.
 * @returns {{ leer: true } | { voll: string } | { delta: { kern: Record<string, {basis: string, wert: any}>, zellen: Array<{feld: string, k: string, alt: any, neu: any}> } }}
 *   `voll` = über den Teilweg nicht darstellbar (Grund), die Oberfläche nimmt dann den Voll-PUT.
 *   `neuAufsetzen` = ein Segment ist unklar und das Delta wäre `voll` (der Rückfall auf den Voll-PUT umginge den
 *   ABA-Schutz) oder `leer` (eine Rücknahme nach unklarer Sendung wäre sonst unsichtbar): erst frisches GET und
 *   neuAufsetzen.
 *   `gesperrt` = nichts senden: eine Konfliktfrage ist offen („frage-offen", auch nicht per keepalive beim
 *   Schließen) oder der Zustand verlangt Neuladen („neu-laden", endgültig bis teilwegStart).
 */
export function deltaBilden(zustand, lokal) {
  if (zustand.phase === "neuLaden") return { gesperrt: "neu-laden" };
  if (zustand.konflikte.length) return { gesperrt: "frage-offen" };
  /* Vorgemerkte Zusammenführung (409) noch nicht angewandt: Die Basis trägt schon den fremden Stand — ein Delta aus dem
     ungemischten lokalen Stand schriebe fremde Änderungen still zurück. Erst mischungAnwenden. */
  if (Array.isArray(zustand.mischen) && zustand.mischen.length) return { gesperrt: "mischen-offen" };
  const r = deltaRoh(zustand, lokal);
  if (zustand.unklar.length && ("voll" in r || "leer" in r)) return { neuAufsetzen: true, grund: "voll" in r ? r.voll : "unklar" };
  return r;
}

function deltaRoh(zustand, lokal) {
  const basis = zustand.basis;
  if (!objekt(lokal)) return { voll: "kein-betrieb" };
  if (lokal === basis) return { leer: true };
  const kern = {};
  const zellen = [];
  const eintraege = [];
  const anhaenge = [];
  const felder = new Set([...Object.keys(basis), ...Object.keys(lokal)]);
  for (const feld of [...felder].sort()) {
    if (UEBERGEHEN.has(feld) || NUR_SERVER_SPIEGEL.includes(feld)) continue;
    const a = basis[feld], b = lokal[feld];
    if (a === b) continue;
    /* L-01 / SV: Beschäftigte und Schichtverantwortung bekommen das Betriebsprotokoll nicht (sicht.mjs: WEG, die Basis ist leer)
       und hängen es auf dem Teilweg nicht an (ANHANG_ROLLEN bleibt unverändert, keine Rechteausweitung). Die Oberfläche legt für
       jede ihrer Änderungen trotzdem einen lokalen Eintrag an (App.jsx mUpd); ohne diese Ausnahme erzwänge er bei Aktionen wie
       „Antrag entscheiden“ einen Voll-PUT („feld:protokoll“, 413 im Großbetrieb). Alle anderen Rollen bleiben beim Anhang- bzw.
       Rückfallweg. */
    if (feld === "protokoll" && (zustand.rolle === "mitarbeiter" || zustand.rolle === "subplaner")) continue;
    if (ZELLFELDER.includes(feld)) {
      const qa = objekt(a) ? a : {}, qb = objekt(b) ? b : {};
      if ((b !== undefined && b !== null && !objekt(b))) return { voll: `form:${feld}` };
      const schluessel = new Set([...Object.keys(qa), ...Object.keys(qb)]);
      for (const k of [...schluessel].sort()) {
        const alt = wertIn(qa, k), neu = wertIn(qb, k);
        if (gleich(alt, neu)) continue;
        if (!schluesselGueltig(k)) return { voll: `schluessel:${feld}` };
        zellen.push({ feld, k, alt, neu });
      }
      continue;
    }
    if (gleich(a, b)) continue;
    /* T-04: Protokoll nur anhängen (Fähigkeit des Servers). Nicht darstellbar (etwas anderes als neue Einträge vorn) → Rückfall. */
    if (ANHANG_FELDER.includes(feld) && Array.isArray(zustand.anhaengen) && zustand.anhaengen.includes(feld)) {
      const r = anhangDelta(feld, a, b);
      if ("voll" in r) return { voll: r.voll };
      anhaenge.push(...r.liste);
      continue;
    }
    /* E-K1 / T-05: Anträge immer je Eintrag (wenn der Server es meldet); Personen je Eintrag, sobald das Feld über der
       Kernfeldgrenze (1 MB) liegt — kleinere Betriebe bleiben bei `kern:personen` (3-Wege-Merge je Eigenschaft). */
    if (EINTRAG_FELDER.includes(feld) && Array.isArray(zustand.eintraege) && zustand.eintraege.includes(feld)
      && (feld !== "personen" || bytes(a) > GRENZEN.kernfeldBytes || bytes(b) > GRENZEN.kernfeldBytes)) {
      if (b === undefined || b === null) return { voll: `loeschen:${feld}` };
      const r = eintragsDelta(feld, a, b);
      if ("voll" in r) return { voll: r.voll };
      eintraege.push(...r.liste);
      continue;
    }
    /* Ein Kernfeld geht nur mit bekannter Basisversion (der Server rechnet sie über die Sicht der Rolle). */
    const v = zustand.versionen[`kern:${feld}`];
    if (typeof v !== "string") return { voll: `feld:${feld}` };
    if (b === undefined || b === null) return { voll: `loeschen:${feld}` };
    kern[feld] = { basis: v, wert: b };
  }
  if (!zellen.length && !Object.keys(kern).length && !eintraege.length && !anhaenge.length) return { leer: true };
  if (zellen.length > GRENZEN.zellen || Object.keys(kern).length > GRENZEN.kernfelder) return { voll: "zu-gross" };
  if (eintraege.length > EINTRAG_GRENZEN.jeFeld) return { voll: "zu-gross" };
  if (anhaenge.length > ANHANG_GRENZEN.jeFeld) return { voll: "zu-gross" };
  const delta = { kern, zellen, ...(eintraege.length ? { eintraege } : {}), ...(anhaenge.length ? { anhaengen: anhaenge } : {}) };
  /* Dieselben Grenzen wie die Formprüfung des Servers (teilweg.mjs teileFormFehler): Was er mit 413/422
     abwiese, geht gar nicht erst über den Teilweg — sonst bliebe es als Sackgasse ausstehend. */
  if (zuTief(delta, GRENZEN.tiefe)) return { voll: "zu-tief" };
  for (const z of zellen) if (bytes(z.neu) > GRENZEN.zellwertBytes || bytes(z.alt) > GRENZEN.zellwertBytes) return { voll: "zu-gross" };
  for (const t of Object.values(kern)) if (bytes(t.wert) > GRENZEN.kernfeldBytes) return { voll: "zu-gross" };
  for (const x of eintraege) if (bytes(x.neu) > EINTRAG_GRENZEN.eintragBytes || bytes(x.alt) > EINTRAG_GRENZEN.eintragBytes) return { voll: "zu-gross" };
  if (bytes(delta) + RUMPF_HUELLE > GRENZEN.rumpfBytes) return { voll: "zu-gross" };
  return { delta };
}

/**
 * T-04: Die neuen Einträge einer Liste, die nur wächst: führende Einträge mit unbekannter Kennung, danach ein Anfang der Basis (am Ende darf
 * die lokale Liste kürzer sein — die Oberfläche kappt sie auf 200/300, der Server kappt allein und gibt ihr Ende nie frei). Alles andere
 * (geänderter oder entfernter Eintrag in der Mitte, Umsortierung, unbekannte Angabe, zu lang) ist nicht darstellbar.
 * @returns {{ liste: Array<{feld: string, id: string, eintrag: any}> } | { voll: string }}
 */
function anhangDelta(feld, a, b) {
  const la = a === undefined || a === null ? [] : a;
  if (!Array.isArray(la) || !Array.isArray(b)) return { voll: `form:${feld}` };
  const bekannt = new Set();
  for (const x of la) if (objekt(x) && x.id !== undefined && x.id !== null) bekannt.add(String(x.id));
  let n = 0;
  while (n < b.length && objekt(b[n]) && !bekannt.has(String(b[n].id))) n++;
  const rest = b.length - n;
  if (rest > la.length) return { voll: `anhang:${feld}` };
  /* Kürzer als die Basis nur, wenn es die Kappung der Oberfläche erklärt (genau 200 oder 300 Einträge); sonst wurde etwas entfernt. */
  if (rest < la.length && !KAPPUNGEN.includes(b.length)) return { voll: `anhang:${feld}` };
  for (let i = 0; i < rest; i++) if (b[n + i] !== la[i] && !gleich(b[n + i], la[i])) return { voll: `anhang:${feld}` };
  const gesehen = new Set();
  const liste = [];
  for (const x of b.slice(0, n)) {
    if (typeof x.id !== "string" || !EINTRAG_ID.test(x.id) || gesehen.has(x.id)) return { voll: `anhang:${feld}` };
    if (Object.keys(x).some((k) => !ANHANG_EINTRAG.has(k))) return { voll: `anhang:${feld}` };
    if (typeof x.zeit !== "string" || !x.zeit || x.zeit.length > ANHANG_GRENZEN.zeitZeichen) return { voll: `anhang:${feld}` };
    if (typeof x.text !== "string" || !x.text || x.text.length > ANHANG_GRENZEN.textZeichen) return { voll: `anhang:${feld}` };
    if (bytes(x) > ANHANG_GRENZEN.eintragBytes) return { voll: "zu-gross" };
    gesehen.add(x.id);
    liste.push({ feld, id: x.id, eintrag: { id: x.id, zeit: x.zeit, text: x.text } });
  }
  return { liste };
}

/** T-04: neue Einträge vorn anlegen (bekannte Kennungen ignorieren), am Ende kappen — wie der Server. */
function anhangAnwenden(liste, eintraege) {
  const l = Array.isArray(liste) ? liste : [];
  const da = new Set();
  for (const x of l) if (objekt(x) && x.id !== undefined && x.id !== null) da.add(String(x.id));
  const neue = eintraege.filter((x) => !da.has(x.id));
  return neue.length ? [...neue, ...l].slice(0, ANHANG_GRENZEN.behalten) : l;
}

/**
 * Änderungen einer Liste mit Kennungen gegenüber der Basis, je Eintrag: { feld, id, alt, neu } (alt/neu null: es gibt ihn nicht).
 * Neue Einträge zuerst und in umgekehrter Reihenfolge — der Server legt jeden vorn an, so bleibt die lokale Reihenfolge.
 * @returns {{ liste: Array<{feld: string, id: string, alt: any, neu: any}> } | { voll: string }}
 */
function eintragsDelta(feld, a, b) {
  const la = a === undefined || a === null ? [] : a;
  if (!Array.isArray(la) || !Array.isArray(b)) return { voll: `form:${feld}` };
  const karte = (l) => {
    const m = new Map();
    for (const x of l) {
      if (!objekt(x) || typeof x.id !== "string" || !EINTRAG_ID.test(x.id) || m.has(x.id)) return null;
      m.set(x.id, x);
    }
    return m;
  };
  const ma = karte(la), mb = karte(b);
  if (!ma || !mb) return { voll: `eintrag:${feld}` };
  const neue = [], geaendert = [], weg = [];
  for (const x of b) {
    if (!ma.has(x.id)) neue.push({ feld, id: x.id, alt: null, neu: x });
    else if (!gleich(ma.get(x.id), x)) geaendert.push({ feld, id: x.id, alt: ma.get(x.id), neu: x });
  }
  for (const x of la) if (!mb.has(x.id)) weg.push({ feld, id: x.id, alt: x, neu: null });
  return { liste: [...neue.reverse(), ...geaendert, ...weg] };
}

/** Eine Liste mit einer Eintragsänderung (anlegen vorn, ändern an Ort und Stelle, entfernen) — wie der Server. */
function eintragAnwenden(liste, z) {
  const l = Array.isArray(liste) ? liste.slice() : [];
  const i = l.findIndex((x) => objekt(x) && x.id === z.id);
  if (z.neu === null) { if (i >= 0) l.splice(i, 1); }
  else if (i >= 0) l[i] = z.neu;
  else l.unshift(z.neu);
  return l;
}

/** Segmentkennungen eines Deltas. */
export function segmente(delta) {
  return [...Object.keys(delta.kern || {}).map(kernId), ...(delta.zellen || []).map((z) => zellId(z.feld, z.k)),
    ...(delta.eintraege || []).map((z) => eintragId(z.feld, z.id)), ...(delta.anhaengen || []).map((z) => anhangId(z.feld, z.id))];
}

/**
 * Den Rumpf für POST /api/bestand/teile bauen. Eine Wiederholung desselben Deltas nach einem unklaren
 * Ausgang (Netz) in DERSELBEN Sitzung behält die Anfragekennung — der Server antwortet dann ohne neu zu
 * schreiben. Jedes andere Delta bekommt eine neue Kennung.
 *
 * ABA-Schutz auch innerhalb der Sitzung: Solange ein Segment unklar ist (Netz weg nach dem Senden), geht
 * NUR genau das unklar gesendete Delta mit derselben Kennung hinaus. Jedes andere Delta — eine weitere
 * Änderung, oder die unklare Sendung ist nicht mehr gemerkt (nach 409/Absage) — bekommt keinen Rumpf
 * (`rumpf: null, neuAufsetzen: true`): Erst frisches GET und `neuAufsetzen`, dann weiter. Sonst ginge ein
 * unklares Segment mit altem Erwartungswert unter neuer Kennung hinaus, und der Server merkte nichts.
 *
 * Die Wiederholvermerke des Servers gelten je Sitzung. Eine Wiederholung aus einer ANDEREN Sitzung (neu
 * angemeldet) prüfte dort nur Erwartungswerte — deshalb zählt dieselbe Sendung nur bei gleicher Sitzung.
 * Kein Rumpf außerdem bei offener Konfliktfrage („frage-offen" — sonst wäre das ein blindes „meins"), in Phase
 * „neuLaden" (endgültig bis teilwegStart) und ohne Sitzungskennung („sitzung-fehlt").
 * @param {() => string} neueKennung  liefert eine zufällige Kennung [A-Za-z0-9_-]{8,64}
 * @param {string} sitzung  Kennung der aktuellen Sitzung (z. B. Abdruck des Tokens), Pflicht, nie an den Server
 * @returns {{ zustand: any, rumpf: any } | { zustand: any, rumpf: null, grund: string, neuAufsetzen?: true }}
 */
export function rumpfBauen(zustand, delta, { durch, neueKennung, sitzung, nachtrag = null }) {
  if (zustand.phase === "neuLaden") return { zustand, rumpf: null, grund: "neu-laden" };
  if (zustand.konflikte.length) return { zustand, rumpf: null, grund: "frage-offen" };
  if (Array.isArray(zustand.mischen) && zustand.mischen.length) return { zustand, rumpf: null, grund: "mischen-offen" };
  if (typeof sitzung !== "string" || !sitzung) return { zustand, rumpf: null, grund: "sitzung-fehlt" };
  const u = zustand.unterwegs;
  const gleichGesendet = !!(u && u.anfrage && typeof u.sitzung === "string" && u.sitzung === sitzung
    && stabil(u.delta) === stabil(delta));
  if (zustand.unklar.length && !gleichGesendet) return { zustand, rumpf: null, grund: "unklar", neuAufsetzen: true };
  const anfrage = gleichGesendet ? u.anfrage : neueKennung();
  const rumpf = { format: TEILWEG_FORMAT, epoche: zustand.epoche, anfrage, ...(durch ? { durch: String(durch).slice(0, 200) } : {}) };
  if (Object.keys(delta.kern).length) rumpf.kern = delta.kern;
  if (delta.zellen.length) rumpf.zellen = delta.zellen;
  if (delta.eintraege && delta.eintraege.length) {
    rumpf.eintraege = {};
    for (const z of delta.eintraege) (rumpf.eintraege[z.feld] = rumpf.eintraege[z.feld] || []).push({ id: z.id, alt: z.alt, neu: z.neu });
  }
  if (delta.anhaengen && delta.anhaengen.length) {
    rumpf.anhaengen = {};
    for (const z of delta.anhaengen) (rumpf.anhaengen[z.feld] = rumpf.anhaengen[z.feld] || []).push(z.eintrag);
  }
  /* W196 (F31 b): Gründe des Plan-Nachtrags — nur, wenn die Oberfläche sie nach 409 ABWEICHUNG_VERGANGEN erfragt hat (das gibt
     es nur mit CENTRIC_PLAN_NACHTRAG; sonst kennt der Server das Feld nicht). Ohne sie bleibt der Rumpf wie bisher. */
  if (objekt(nachtrag) && Object.keys(nachtrag).length) rumpf.nachtrag = nachtrag;
  return { zustand: { ...zustand, phase: "unterwegs", unterwegs: { delta, anfrage, sitzung } }, rumpf };
}

/** Basis ⊕ Delta (nur die berührten Felder werden neu angelegt). */
function basisMit(basis, delta) {
  const neu = { ...basis };
  for (const [feld, t] of Object.entries(delta.kern || {})) neu[feld] = t.wert;
  const kopiert = new Set();
  for (const z of delta.zellen || []) {
    if (!kopiert.has(z.feld)) { neu[z.feld] = objekt(basis[z.feld]) ? { ...basis[z.feld] } : {}; kopiert.add(z.feld); }
    if (z.neu === null) delete neu[z.feld][z.k];
    else neu[z.feld][z.k] = z.neu;
  }
  for (const z of delta.eintraege || []) neu[z.feld] = eintragAnwenden(neu[z.feld], z);
  /* T-04: je Feld die neuen Einträge in der Reihenfolge des Deltas (neueste zuerst) vorn anlegen. */
  const felderA = new Set((delta.anhaengen || []).map((z) => z.feld));
  for (const feld of felderA) neu[feld] = anhangAnwenden(neu[feld], delta.anhaengen.filter((z) => z.feld === feld).map((z) => z.eintrag));
  return neu;
}

/**
 * Die Basis auf die Fassung des Servers setzen: die Einträge, so wie sie nach dem Speichern gespeichert sind (die Kette
 * normalisiert, z. B. leere Felder) bzw. wie sie bei einem Konflikt aktuell sind. Nur so passt `alt` der nächsten Änderung.
 * @param {Array<{feld: string, id: string, wert: any}>} fassung
 */
function basisMitFassung(basis, fassung) {
  const neu = { ...basis };
  for (const f of fassung) neu[f.feld] = eintragAnwenden(neu[f.feld], { id: f.id, neu: f.wert === undefined ? null : f.wert });
  return neu;
}

/**
 * Die Einträge, deren Erwartungswert beim Server nicht mehr stimmt: 409 `konflikt.eintraege`, soweit es eigene Einträge dieses
 * Deltas sind (alles andere wird übergangen).
 * @returns {Array<{feld: string, id: string, alt: any, meins: any, aktuell: any}>}
 */
function eintragsKonflikte(delta, konflikt) {
  const aus = [];
  for (const k of Array.isArray(konflikt && konflikt.eintraege) ? konflikt.eintraege : []) {
    if (!k || typeof k.feld !== "string" || typeof k.id !== "string") continue;
    const eigen = (delta.eintraege || []).find((x) => x.feld === k.feld && x.id === k.id);
    if (!eigen) continue;
    aus.push({ feld: k.feld, id: k.id, alt: eigen.alt, meins: eigen.neu, aktuell: k.aktuell === undefined ? null : k.aktuell });
  }
  return aus;
}

/**
 * Verständlicher Satz zu einem verworfenen Eintrag (Konflikt: der Server hat gewonnen).
 * @param {{feld: string, alt: any, meins: any, aktuell: any}} v
 */
export function eintragHinweisText(v) {
  const dran = v.feld === "anfragen" ? "Der Antrag" : v.feld === "personen" ? "Die Person" : "Der Eintrag";
  const schluss = " Deine Änderung wurde nicht gespeichert; der Stand des Servers ist übernommen.";
  if (v.aktuell === null) return `${dran} wurde inzwischen zurückgezogen oder entfernt.${schluss}`;
  if (v.alt === null) return `${dran} ist bereits gespeichert (vielleicht von einem anderen Gerät).${schluss}`;
  const st = v.aktuell && v.aktuell.status;
  if (v.feld === "anfragen" && (st === "genehmigt" || st === "abgelehnt") && (!v.alt || v.alt.status !== st)) {
    const wer = v.aktuell.durch ? ` (${String(v.aktuell.durch).slice(0, 80)})` : "";
    return `${dran} wurde inzwischen ${st === "genehmigt" ? "genehmigt" : "abgelehnt"}${wer}.${schluss}`;
  }
  const pronomen = v.feld === "personen" ? "sie" : "ihn";
  return `${dran} wurde inzwischen geändert.${schluss} Bitte prüfe ${pronomen} und versuche es bei Bedarf noch einmal.`;
}

/**
 * Nach dem Speichern: den lokalen Eintrag auf die Fassung des Servers setzen, aber nur, wenn er noch genau dem Gesendeten
 * entspricht (eine Eingabe währenddessen bleibt; sie wird gegen die neue Basis als nächste Änderung geschickt).
 * @param {Array<{feld: string, id: string, gesendet: any, wert: any}>} aufgenommen
 */
export function eintraegeNachSpeichern(lokal, aufgenommen) {
  if (!objekt(lokal)) return lokal;
  let neu = lokal;
  for (const f of aufgenommen) {
    const liste = Array.isArray(neu[f.feld]) ? neu[f.feld] : null;
    const i = liste ? liste.findIndex((x) => objekt(x) && x.id === f.id) : -1;
    if (i < 0 || !gleich(liste[i], f.gesendet) || gleich(liste[i], f.wert)) continue;
    if (neu === lokal) neu = { ...lokal };
    neu[f.feld] = eintragAnwenden(liste, { id: f.id, neu: f.wert });
  }
  return neu;
}

/**
 * Den lokalen Stand mit den Fassungen des Servers abgleichen: verworfene Einträge ganz auf den Stand des Servers setzen
 * (eine spätere Änderung desselben Eintrags aus dem alten Stand dürfte sonst die Entscheidung überschreiben).
 * @returns {any} neuer lokaler Stand (oder derselbe, wenn sich nichts ändert)
 */
export function eintraegeSetzen(lokal, fassung) {
  if (!objekt(lokal) || !fassung.length) return lokal;
  let neu = lokal;
  for (const f of fassung) {
    const liste = Array.isArray(neu[f.feld]) ? neu[f.feld] : null;
    if (!liste) continue;
    const i = liste.findIndex((x) => objekt(x) && x.id === f.id);
    const wert = f.wert === undefined ? null : f.wert;
    if (i >= 0 ? gleich(liste[i], wert) : wert === null) continue;
    if (neu === lokal) neu = { ...lokal };
    neu[f.feld] = eintragAnwenden(liste, { id: f.id, neu: wert });
  }
  return neu;
}

/* ------------------------------------------------------------------------ */
/* Antwort des Servers                                                      */

/** Serverseitig beim Speichern entfernte Einträge (z. B. verwaiste `einsatzbereiche` nach Dienst-Entfernung) in der Basis mitführen. */
function basisMitBereinigt(basis, bereinigtListe) {
  if (!bereinigtListe.length) return basis;
  const neu = { ...basis };
  for (const b of bereinigtListe) {
    if (!objekt(neu[b.feld])) continue;
    const kopie = { ...neu[b.feld] };
    for (const k of b.keys) delete kopie[k];
    neu[b.feld] = kopie;
  }
  return neu;
}

/**
 * Nach dem Speichern: serverseitig bereinigte Schlüssel auch lokal entfernen, aber nur wenn sie noch dem vorherigen
 * Basiswert entsprechen (eine parallele Eingabe während des Sendens bleibt erhalten).
 * @param {any} lokal
 * @param {Array<{feld: string, keys: string[], vorher: Record<string, any>}>} bereinigtListe
 */
export function bereinigtNachSpeichern(lokal, bereinigtListe) {
  if (!objekt(lokal) || !Array.isArray(bereinigtListe) || !bereinigtListe.length) return lokal;
  let neu = lokal;
  for (const b of bereinigtListe) {
    if (!objekt(neu[b.feld])) continue;
    let kopie = null;
    for (const k of b.keys) {
      if (!hat(neu[b.feld], k)) continue;
      if (!gleich(neu[b.feld][k], b.vorher[k])) continue;
      if (!kopie) kopie = { ...neu[b.feld] };
      delete kopie[k];
    }
    if (kopie) {
      if (neu === lokal) neu = { ...lokal };
      neu[b.feld] = kopie;
    }
  }
  return neu;
}

/**
 * Antwort auf einen gesendeten Rumpf verarbeiten.
 * @param {any} zustand
 * @param {{ status: number|null, daten?: any, netz?: boolean }} antwort  `netz: true` = keine Antwort (Ausgang unklar)
 * @returns {{ zustand: any, ergebnis: "gespeichert"|"konflikt"|"neuLaden"|"neuAufsetzen"|"voll"|"absage"|"fehler", meldung?: string }}
 *   `neuAufsetzen` = frisches GET und neuAufsetzen; `voll` = Rückfall auf den Voll-PUT.
 */
export function antwortVerarbeiten(zustand, antwort) {
  const u = zustand.unterwegs;
  if (!u) return { zustand, ergebnis: "fehler" };
  const d = (antwort && antwort.daten) || {};
  const status = antwort ? antwort.status : null;
  const ohne = { ...zustand, unterwegs: null, phase: "bereit" };
  if (status === 200 && d.ok) {
    const ids = new Set(segmente(u.delta));
    /* E-K1: Einträge in der Fassung des Servers (normalisiert): Basis, und — solange der lokale Eintrag noch dem Gesendeten
       entspricht — auch der lokale Stand (eintraegeNachSpeichern). */
    const aufgenommen = [];
    if (objekt(d.eintraege)) for (const z of u.delta.eintraege || []) {
      const liste = Array.isArray(d.eintraege[z.feld]) ? d.eintraege[z.feld] : [];
      const x = z.neu === null ? null : liste.find((y) => y && y.id === z.id);
      if (x && x.wert !== undefined && x.wert !== null) aufgenommen.push({ feld: z.feld, id: z.id, gesendet: z.neu, wert: x.wert });
    }
    const bereinigtListe = [];
    const kernMitWert = new Set(Object.keys(u.delta.kern || {}));
    const basisNachDelta = basisMit(zustand.basis, u.delta);
    const ebBasisStimmt = hat(u.delta.kern || {}, "einsatzbereiche")
      || (objekt(d.bereinigt) && typeof d.bereinigt.vorherVersion === "string"
        && d.bereinigt.vorherVersion === zustand.versionen["kern:einsatzbereiche"]);
    if (ebBasisStimmt && objekt(d.bereinigt) && Array.isArray(d.bereinigt.einsatzbereiche) && d.bereinigt.einsatzbereiche.length && objekt(basisNachDelta.einsatzbereiche)) {
      const vorher = {};
      const keys = [];
      for (const k of d.bereinigt.einsatzbereiche) {
        if (typeof k !== "string" || !hat(basisNachDelta.einsatzbereiche, k)) continue;
        vorher[k] = basisNachDelta.einsatzbereiche[k];
        keys.push(k);
      }
      if (keys.length) {
        bereinigtListe.push({ feld: "einsatzbereiche", keys, vorher });
        kernMitWert.add("einsatzbereiche");
      }
    }
    return { ergebnis: "gespeichert", aufgenommen, ...(bereinigtListe.length ? { bereinigt: bereinigtListe } : {}),
      zustand: { ...ohne, basis: basisMitBereinigt(basisMitFassung(basisNachDelta, aufgenommen), bereinigtListe),
      /* Versionen der geschriebenen Kernfelder und serverseitig bereinigter Zuordnungen (`einsatzbereiche`). */
      versionen: versionenMit(zustand.versionen, d.versionen, kernMitWert),
      epoche: typeof d.epoche === "string" && d.epoche ? d.epoche : zustand.epoche,
      unklar: zustand.unklar.filter((x) => !ids.has(x)) } };
  }
  if (status === 409 && d.code === "NEU_LADEN")
    return { ergebnis: "neuLaden", zustand: { ...ohne, phase: "neuLaden", ausstehendBeiNeuLaden: u.delta } };
  if (status === 409 && d.code === "TEILE_KONFLIKT" && objekt(d.konflikt)) {
    let k = konfliktUebernehmen(ohne, u.delta, d);
    /* E-K1: Einträge, deren Erwartungswert nicht mehr stimmt — der Stand des Servers gilt, die eigene Änderung daran fällt weg. */
    const verworfen = eintragsKonflikte(u.delta, d.konflikt);
    if (verworfen.length) {
      const fassung = verworfen.map((v) => ({ feld: v.feld, id: v.id, wert: v.aktuell }));
      const weg = new Set(verworfen.map((v) => eintragId(v.feld, v.id)));
      k = { ...k, basis: basisMitFassung(k.basis, fassung), unklar: k.unklar.filter((x) => !weg.has(x)) };
    }
    /* Zusammenführbare Kernfelder: erst mischungAnwenden auf den jüngsten lokalen Stand (teilweg-steuerung.js). */
    if (k.mischen.length) return { ergebnis: "mischen", zustand: k, verworfen };
    /* Nur Einträge betroffen: die Oberfläche setzt sie lokal auf den Stand des Servers; der Rest geht weiter hinaus. */
    if (verworfen.length && !k.konflikte.length) return { ergebnis: "verworfen", zustand: k, verworfen };
    /* Ein Konflikt, der keines der eigenen Segmente nennt, ist nicht deutbar: nicht still wiederholen
       (das liefe endlos in denselben 409), sondern neu laden lassen. */
    if (!k.konflikte.length) return { ergebnis: "neuLaden", zustand: { ...ohne, phase: "neuLaden", ausstehendBeiNeuLaden: u.delta } };
    return { ergebnis: "konflikt", zustand: k, verworfen };
  }
  if (antwort && antwort.netz) {
    /* Ausgang unklar: Das Delta bleibt ausstehend (lokal steht es ja noch), die Kennung bleibt für eine
       Wiederholung in dieser Sitzung, und die Segmente gelten bis zur Klärung als unklar. */
    const unklar = [...new Set([...zustand.unklar, ...segmente(u.delta)])].sort();
    return { ergebnis: "fehler", zustand: { ...ohne, unklar, unterwegs: u } };
  }
  /* Zu groß für den Teilweg (Grenzen des Servers enger als gespiegelt): keine Sackgasse — Rückfall auf den
     Voll-PUT, dessen Drei-Wege-Abgleich fremde Änderungen weiter erkennt. Ist etwas unklar, umginge auch der
     Voll-PUT den ABA-Schutz: erst neu aufsetzen. */
  if (status === 413 && d.code === "TEILE_ZU_GROSS")
    return { ergebnis: zustand.unklar.length ? "neuAufsetzen" : "voll", zustand: ohne,
      meldung: String(d.text || "Zu viele Änderungen auf einmal.") };
  /* Kennung mit anderem Inhalt: Nach dem ABA-Schutz in rumpfBauen ein Fehler dieser Oberfläche, kein
     Rechtefall. Nichts geschrieben; neu laden und gegen die frische Sicht aufsetzen. */
  if (status === 422 && d.code === "ANFRAGE_WIEDERVERWENDET")
    return { ergebnis: "neuAufsetzen", zustand: ohne,
      meldung: "Diese Änderung ließ sich nicht eindeutig zuordnen und wurde nicht gespeichert. Bitte neu laden — "
        + "deine Änderungen bleiben bis dahin erhalten und werden danach mit dem aktuellen Stand abgeglichen." };
  /* W196: 409 ABWEICHUNG_VERGANGEN (Plan-Nachtrag fehlt) ist eine solche Absage, kein Versionskonflikt — die Frage nach dem
     Grund stellt speicher.js (onNachtrag), nicht das Konfliktfenster. */
  /* Jede andere Absage (403, 409 Fachbefunde/Abschluss/Personalnummer, 413, 422, 429, 5xx): Der Server hat
     nichts geschrieben. Basis bleibt, die eigenen Änderungen bleiben ausstehend. */
  return { ergebnis: status && status < 500 && status !== 429 ? "absage" : "fehler", zustand: ohne,
    meldung: String(d.text || d.fehler || "Nicht gespeichert.") };
}

/**
 * Versionen aus einer Antwort übernehmen — die eines Kernfelds NUR, wenn die Basis zugleich den Wert dazu bekommt
 * (`kernMitWert`). Sonst passten Basiswert und Basisversion nicht mehr zusammen: Die 409-Antwort trägt die Versionen
 * ALLER Kernfelder der Sicht; mit ihnen, aber dem alten Basiswert, ginge eine spätere Änderung eines anderen
 * Kernfelds mit der neuen Version durch und überschriebe still eine fremde Änderung, die die Person nie gesehen hat
 * (gefunden von der Modellprüfung, Teil 2). Monatsversionen sind nur Auskunft (kein Erwartungswert).
 */
function versionenMit(alt, neu, kernMitWert) {
  const aus = { ...alt };
  if (!objekt(neu)) return aus;
  for (const [k, v] of Object.entries(neu)) {
    if (k.startsWith("kern:") && !kernMitWert.has(k.slice(5))) continue;
    aus[k] = v;
  }
  return aus;
}

/** 409 TEILE_KONFLIKT: aktuelle Werte der streitigen Teile in die Basis, Fragen je Zelle/Feld anlegen. */
function konfliktUebernehmen(zustand, delta, d) {
  let basis = zustand.basis;
  /* Kernversionen nur über die streitigen Kernfelder unten (f.version, mit aktuellem Wert). */
  const versionen = versionenMit(zustand.versionen, d.versionen, new Set());
  const fragen = new Map(zustand.konflikte.map((f) => [f.id, f]));
  const kopiert = new Set();
  for (const z of Array.isArray(d.konflikt.zellen) ? d.konflikt.zellen : []) {
    if (!z || !ZELLFELDER.includes(z.feld) || typeof z.k !== "string") continue;
    const eigen = (delta.zellen || []).find((x) => x.feld === z.feld && x.k === z.k);
    if (!eigen) continue;   // nur eigene Segmente können streitig sein — alles andere übergehen (fail-closed)
    if (basis === zustand.basis) basis = { ...basis };
    if (!kopiert.has(z.feld)) { basis[z.feld] = objekt(basis[z.feld]) ? { ...basis[z.feld] } : {}; kopiert.add(z.feld); }
    const aktuell = z.aktuell === undefined ? null : z.aktuell;
    if (aktuell === null) delete basis[z.feld][z.k]; else basis[z.feld][z.k] = aktuell;
    fragen.set(zellId(z.feld, z.k), { id: zellId(z.feld, z.k), art: "zelle", feld: z.feld, k: z.k, meins: eigen.neu, fremd: aktuell });
  }
  const mischen = [];
  for (const f of Array.isArray(d.konflikt.kern) ? d.konflikt.kern : []) {
    if (!f || typeof f.feld !== "string" || !hat(delta.kern, f.feld)) continue;
    const alt = zustand.basis[f.feld];
    if (basis === zustand.basis) basis = { ...basis };
    const aktuell = f.aktuell === undefined ? null : f.aktuell;
    if (aktuell === null) delete basis[f.feld]; else basis[f.feld] = aktuell;
    if (typeof f.version === "string") versionen[`kern:${f.feld}`] = f.version;
    /* B-TW1: zusammenführbar (Liste mit Kennungen, Version zum Wert bekannt) → vormerken statt einer Frage je Kernfeld. */
    if (MISCHBAR.includes(f.feld) && typeof f.version === "string"
      && !("unmischbar" in eintraegeMischen(alt, delta.kern[f.feld].wert, aktuell))) {
      mischen.push({ feld: f.feld, alt, fremd: aktuell, vorsichtig: zustand.unklar.includes(kernId(f.feld)) ? { gesendet: delta.kern[f.feld].wert } : false });
      continue;
    }
    fragen.set(kernId(f.feld), { id: kernId(f.feld), art: "kern", feld: f.feld, meins: delta.kern[f.feld].wert, fremd: aktuell });
  }
  const konflikte = [...fragen.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const wahl = Object.fromEntries(Object.entries(zustand.wahl).filter(([id]) => fragen.has(id)));
  return { ...zustand, basis, versionen, konflikte, wahl, mischen, phase: konflikte.length ? "konflikt" : "bereit" };
}

/* ------------------------------------------------------------------------ */
/* Wahl je Zelle/Feld                                                       */

export const WAHLEN = Object.freeze(["fremd", "meins"]);

/** Wahl für eine Frage setzen (idempotent; unbekannte Frage oder Wahl ändert nichts). */
export function waehlen(zustand, id, wahl) {
  if (!WAHLEN.includes(wahl) || !zustand.konflikte.some((f) => f.id === id)) return zustand;
  if (zustand.wahl[id] === wahl) return zustand;
  return { ...zustand, wahl: { ...zustand.wahl, [id]: wahl } };
}

export const offeneFragen = (zustand) => zustand.konflikte.filter((f) => !WAHLEN.includes(zustand.wahl[f.id])).length;

/**
 * Alle Fragen entschieden → lokalen Betrieb anpassen und den Konflikt schließen.
 * „fremd": lokal = aktueller Wert des Servers (Zelle gelöscht, wenn er null ist) — für diese Zelle geht nichts
 * mehr hinaus. „meins": lokal bleibt; die Basis trägt schon den aktuellen Wert, das nächste Delta schickt also
 * bewusst `alt = aktuell`. Gibt null zurück, solange eine Frage offen ist.
 * @returns {{ zustand: any, lokal: any } | null}
 */
export function aufloesen(zustand, lokal) {
  if (zustand.phase !== "konflikt" || offeneFragen(zustand) > 0) return null;
  let neu = lokal;
  const kopiert = new Set();
  for (const f of zustand.konflikte) {
    if (zustand.wahl[f.id] !== "fremd") continue;
    if (neu === lokal) neu = { ...lokal };
    if (f.art === "eintrag") {
      neu[f.feld] = eintragFremdSetzen(neu[f.feld], f, zustand.basis[f.feld]);
      continue;
    }
    if (f.art === "kern") {
      if (f.fremd === null) delete neu[f.feld]; else neu[f.feld] = f.fremd;
      continue;
    }
    if (!kopiert.has(f.feld)) { neu[f.feld] = objekt(neu[f.feld]) ? { ...neu[f.feld] } : {}; kopiert.add(f.feld); }
    if (f.fremd === null) delete neu[f.feld][f.k]; else neu[f.feld][f.k] = f.fremd;
  }
  /* Entschiedene Segmente sind nicht mehr unklar: Die Person hat den aktuellen Wert gesehen. */
  const ids = new Set(zustand.konflikte.map((f) => f.id));
  return { lokal: neu, zustand: { ...zustand, phase: "bereit", konflikte: [], wahl: {},
    unklar: zustand.unklar.filter((x) => !ids.has(x)), unterwegs: null } };
}

/* ------------------------------------------------------------------------ */
/* Neu aufsetzen (frisches GET, auch nach Sitzungswechsel)                  */

/**
 * Ausstehende Änderungen gegen eine frische Sicht neu aufsetzen (2.4, Auflage aus 7.2).
 * - Andere Epoche → Phase „neuLaden" mit der Liste des Ausstehenden; nichts wird übertragen.
 * - Sonst: frische Sicht wird Basis. Je ausstehender Zelle/Feld:
 *   frischer Wert = mein Wert → erledigt; frischer Wert = mein Erwartungswert und Ausgang NICHT unklar →
 *   bleibt ausstehend; sonst → Frage (auch bei unklarem Ausgang, ABA-Schutz).
 *
 * Der neue lokale Stand ist IMMER die frische Sicht, überlagert nur mit den eigenen ausstehenden Segmenten
 * (Zellen/Kernfelder des eigenen Deltas, die nicht erledigt sind). Alles, was andere inzwischen geändert haben,
 * kommt aus der frischen Sicht — der alte lokale Stand darf sonst nichts beitragen, sonst schickte das nächste
 * Delta fremde Änderungen mit dem frischen Wert als Erwartungswert still zurück.
 *
 * Ist das Ausstehende über den Teilweg nicht darstellbar (`voll`: Feld ohne Version, gelöschtes Kernfeld,
 * Grenzen), gibt es kein stilles „aufgesetzt": Phase „neuLaden" mit Grund; `lokal` bleibt der alte Stand,
 * damit die Oberfläche ihn als Datei sichern kann, bevor sie neu lädt.
 * @returns {{ zustand: any, lokal: any, ergebnis: "aufgesetzt"|"konflikt"|"neuLaden"|"aus" }}
 */
export function neuAufsetzen(zustand, antwort, lokal) {
  /* „neuLaden" ist endgültig: Der Ausweg ist teilwegStart (nach Sicherung als Datei), nie ein weiterer Abgleich
     des alten lokalen Stands gegen eine frische Sicht. */
  if (zustand.phase === "neuLaden") return { ergebnis: "neuLaden", zustand, lokal };
  /* Eine vorgemerkte Zusammenführung zuerst anwenden (sonst bildete deltaRoh das Delta aus ungemischtem Stand). */
  if (Array.isArray(zustand.mischen) && zustand.mischen.length) ({ zustand, lokal } = mischungAnwenden(zustand, lokal));
  const frisch = teilwegStart(antwort, zustand.mandantId, zustand.rolle);
  if (!frisch) return { ergebnis: "aus", zustand: null, lokal };
  /* Nicht nur unklare Segmente, auch jede noch nicht aufgelöste Konfliktfrage: Ihre Basis trägt schon den
     fremden Wert. Ohne das würde aus einer offenen Frage nach dem Neuladen still „meins". */
  const unklar = new Set([...zustand.unklar, ...zustand.konflikte.map((f) => f.id)]);
  const neuLaden = (aus) => ({ ergebnis: "neuLaden", lokal,
    zustand: { ...frisch, phase: "neuLaden", unklar: [...unklar].sort(), ausstehendBeiNeuLaden: aus } });
  const alt = deltaRoh(zustand, lokal);
  if ("voll" in alt) return neuLaden({ voll: alt.voll });
  const offen = "delta" in alt ? alt.delta : { kern: {}, zellen: [] };
  const hinweise = [];
  if (frisch.epoche !== zustand.epoche) {
    if (!segmente(offen).length && !unklar.size) return { ergebnis: "aufgesetzt", zustand: frisch, lokal: frisch.basis };
    return neuLaden(offen);
  }
  const fragen = [];
  const ueberlagern = { kern: {}, zellen: [], eintraege: [], anhaengen: [] };
  /* Unklare Segmente OHNE ausstehende Änderung (etwa: gesendet, Ausgang unklar, dann lokal zurückgenommen):
     Der lokale Wert ist die Absicht. Weicht der frische Wert ab, wird daraus eine Frage — sonst ginge die
     Rücknahme still verloren, wenn die erste Sendung doch angekommen war. */
  const imDelta = new Set(segmente(offen));
  for (const id of [...unklar].sort()) {
    if (imDelta.has(id)) continue;
    if (id.startsWith("z:")) {
      const rest = id.slice(2), i = rest.indexOf(":");
      const feld = rest.slice(0, i), k = rest.slice(i + 1);
      if (!ZELLFELDER.includes(feld)) continue;
      const meins = wertIn(lokal[feld], k), jetzt = wertIn(frisch.basis[feld], k);
      if (gleich(meins, jetzt)) continue;
      ueberlagern.zellen.push({ feld, k, alt: null, neu: meins });
      fragen.push({ id, art: "zelle", feld, k, meins, fremd: jetzt });
    } else if (id.startsWith("k:")) {
      const feld = id.slice(2);
      const meins = hat(lokal, feld) ? lokal[feld] : null, jetzt = hat(frisch.basis, feld) ? frisch.basis[feld] : null;
      if (gleich(meins, jetzt)) continue;
      /* Ein Kernfeld lässt sich nicht löschen: fehlt es lokal, nicht darstellbar → neu laden mit Sicherung. */
      if (meins === null) return neuLaden({ voll: `loeschen:${feld}` });
      /* B-TW1: auch hier je Eintrag und Eigenschaft — vorsichtig genau für das, was die unklare Sendung änderte. */
      const gesendet = zustand.unterwegs && zustand.unterwegs.delta && zustand.unterwegs.delta.kern && zustand.unterwegs.delta.kern[feld];
      const r = MISCHBAR.includes(feld) ? eintraegeMischen(zustand.basis[feld], meins, jetzt, gesendet ? { gesendet: gesendet.wert } : true) : null;
      if (r && !("unmischbar" in r)) {
        ueberlagern.kern[feld] = { basis: "", wert: r.wert };
        for (const q of r.fragen) fragen.push(eintragFrage(feld, q));
        continue;
      }
      ueberlagern.kern[feld] = { basis: "", wert: meins };
      fragen.push({ id, art: "kern", feld, meins, fremd: jetzt });
    }
  }
  /* E-K1: ausstehende Einträge. Steht der Eintrag schon auf meinem Wert, ist es erledigt; ist er noch auf meinem Erwartungswert
     (und der Ausgang nicht unklar), bleibt die Änderung ausstehend; sonst gilt der Stand des Servers (Hinweis, keine Frage). */
  for (const z of offen.eintraege || []) {
    const liste = Array.isArray(frisch.basis[z.feld]) ? frisch.basis[z.feld] : [];
    const jetzt = liste.find((x) => objekt(x) && x.id === z.id) || null;
    if (gleich(jetzt, z.neu)) continue;
    if (gleich(jetzt, z.alt) && !unklar.has(eintragId(z.feld, z.id))) { ueberlagern.eintraege.push(z); continue; }
    if (z.feld === "anfragen" && z.alt === null && jetzt !== null && z.neu !== null && jetzt.personId === z.neu.personId && jetzt.status === z.neu.status) continue;   // eigene Anlage, vom Server normalisiert
    hinweise.push(eintragHinweisText({ feld: z.feld, alt: z.alt, meins: z.neu, aktuell: jetzt }));
  }
  /* T-04: ausstehende Protokolleinträge bleiben ausstehend, soweit der frische Stand ihre Kennung nicht schon hat (kein Konflikt möglich). */
  for (const z of offen.anhaengen || []) {
    const liste = Array.isArray(frisch.basis[z.feld]) ? frisch.basis[z.feld] : [];
    if (!liste.some((x) => objekt(x) && String(x.id) === z.id)) ueberlagern.anhaengen.push(z);
  }
  for (const z of offen.zellen) {
    const jetzt = wertIn(frisch.basis[z.feld], z.k);
    if (gleich(jetzt, z.neu)) continue;
    ueberlagern.zellen.push(z);
    if (gleich(jetzt, z.alt) && !unklar.has(zellId(z.feld, z.k))) continue;
    fragen.push({ id: zellId(z.feld, z.k), art: "zelle", feld: z.feld, k: z.k, meins: z.neu, fremd: jetzt });
  }
  for (const [feld, t] of Object.entries(offen.kern)) {
    const jetzt = hat(frisch.basis, feld) ? frisch.basis[feld] : null;
    if (gleich(jetzt, t.wert)) continue;
    /* Vorsicht (ABA): Sendung des Felds unklar → ganzes Feld; offene Eintragsfragen → genau diese Einträge/Eigenschaften. */
    const offeneE = offeneEintraege(zustand.konflikte, feld);
    const gesendet = zustand.unterwegs && zustand.unterwegs.delta && zustand.unterwegs.delta.kern && zustand.unterwegs.delta.kern[feld];
    const vorsichtig = unklar.has(kernId(feld)) ? (gesendet ? { gesendet: gesendet.wert } : true) : offeneE.size ? offeneE : false;
    if (frisch.versionen[`kern:${feld}`] === t.basis && !vorsichtig) { ueberlagern.kern[feld] = t; continue; }
    /* B-TW1: zusammenführbar → je Eintrag und Eigenschaft (gleiche Regel wie nach 409). */
    const r = MISCHBAR.includes(feld) ? eintraegeMischen(zustand.basis[feld], t.wert, jetzt, vorsichtig) : null;
    if (r && !("unmischbar" in r)) {
      ueberlagern.kern[feld] = { basis: "", wert: r.wert };
      for (const q of r.fragen) fragen.push(eintragFrage(feld, q));
      continue;
    }
    ueberlagern.kern[feld] = t;
    fragen.push({ id: kernId(feld), art: "kern", feld, meins: t.wert, fremd: jetzt });
  }
  fragen.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { ergebnis: fragen.length ? "konflikt" : "aufgesetzt", lokal: basisMit(frisch.basis, ueberlagern),
    zustand: { ...frisch, konflikte: fragen, phase: fragen.length ? "konflikt" : "bereit" }, ...(hinweise.length ? { hinweise } : {}) };
}

/* ------------------------------------------------------------------------ */
/* Texte für das Konfliktfenster                                            */

const DATUM = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

function zellwertText(feld, w, m) {
  if (w === null || w === undefined || w === "") return "leer";
  if (feld === "abweichungen") {
    if (w === "-") return "frei";
    const d = Array.isArray(m && m.dienstarten) ? m.dienstarten.find((x) => x && x.id === w) : null;
    return d && d.name ? `${d.name} (${w})` : String(w);
  }
  if (objekt(w) && (w.start || w.ende)) return `${w.start || "?"}–${w.ende || "?"}${w.bestaetigt ? `, ${bestaetigtText(w)}` : ""}`;
  return typeof w === "string" ? w : "geändert";
}

/** Lesbare Werte häufiger Anzeigeeinstellungen (wie in den Einstellungen benannt). */
const EINSTELLUNGSWERTE = Object.freeze({ kompakt: "Kompakt", komfortabel: "Komfortabel", hell: "Hell", dunkel: "Dunkel",
  auto: "Wie das Gerät" });

function eigenschaftText(prop, w, da) {
  if (!da || w === null || w === undefined || w === "") return "leer";
  if (w === true) return "an";
  if (w === false) return "aus";
  if (typeof w === "string" && PERSOENLICHE_EINSTELLUNGEN.includes(prop) && hat(EINSTELLUNGSWERTE, w)) return EINSTELLUNGSWERTE[w];
  /* Listen und Objekte kurz ausgeschrieben (nur Werte aus der Sicht der Rolle), damit nicht blind entschieden wird (NIEDRIG-5). */
  const s = typeof w === "string" || typeof w === "number" ? String(w)
    : Array.isArray(w) && w.every((x) => typeof x === "string" || typeof x === "number") ? (w.length ? w.join(", ") : "leer")
      : stabil(w);
  return s.length > 80 ? `${s.slice(0, 79)}…` : s;
}

/** Name eines Eintrags: Person „Vorname Nachname", sonst Name/Titel, sonst die Kennung. */
function eintragName(feld, e, id) {
  if (!objekt(e)) return id;
  if (feld === "personen") return [e.vorname, e.nachname].filter((x) => typeof x === "string" && x).join(" ") || id;
  for (const k of ["name", "titel", "bezeichnung"]) if (typeof e[k] === "string" && e[k]) return e[k];
  return id;
}

/* Review NIEDRIG-8: Wer kein Personal anlegen darf (z. B. Schichtverantwortung), bekäme nach „Meins setzen“ bei einer fremd
   entfernten Person eine Absage (403, nichts verloren). Diese Logikschicht kennt die Rolle nicht und das Fenster
   (teilkonflikt.jsx) ist gepinnt; deshalb steht die Folge vorab im Hinweis der Frage — keine neuen Rechte. */
const WIEDER_ANLEGEN = " „Meins setzen“ legt die Person (wieder) an. Das geht nur mit dem Recht, Personal anzulegen — sonst wird"
  + " das Speichern abgelehnt; dann „Fremdes übernehmen“ wählen.";

function eintragText(frage, m, bezeichne) {
  const b = (feld, prop) => { const x = typeof bezeichne === "function" ? bezeichne(feld, prop) : null; return typeof x === "string" && x ? x : prop || feld; };
  const liste = Array.isArray(m && m[frage.feld]) ? m[frage.feld] : [];
  const lokalE = liste.find((x) => objekt(x) && String(x.id) === frage.eintrag);
  if (frage.prop === null) {
    const e = objekt(frage.fremd) ? frage.fremd : frage.meins;
    const name = eintragName(frage.feld, e, frage.eintrag);
    const wer = frage.feld === "personen" ? `Person ${name}` : `${b(frage.feld, null)}: ${name}`;
    /* Neutral formuliert: Im vorsichtigen Fall (unklare Sendung) hat womöglich niemand sonst etwas geändert (Review NIEDRIG-4). */
    if (frage.meinsDa && frage.fremdDa)
      return { titel: `${wer} doppelt angelegt`, meins: "deine Fassung", fremd: "die gespeicherte Fassung",
        hinweis: "Zwei Einträge mit derselben Kennung. Die nicht gewählte Fassung wird nicht gespeichert." };
    return { titel: `${wer} entfernt oder geändert`,
      meins: frage.meinsDa ? "behalten, wie bei dir" : "entfernt",
      fremd: frage.fremdDa ? "behalten, wie gespeichert" : "entfernt",
      hinweis: frage.meinsDa ? `Im gespeicherten Stand fehlt dieser Eintrag; bei dir ist er vorhanden.${frage.feld === "personen" ? WIEDER_ANLEGEN : ""}`
        : "Bei dir ist dieser Eintrag entfernt; im gespeicherten Stand ist er vorhanden." };
  }
  const name = eintragName(frage.feld, lokalE, frage.eintrag);
  const eigen = b(frage.feld, frage.prop);
  const persoenlich = frage.feld === "personen" && PERSOENLICHE_EINSTELLUNGEN.includes(frage.prop);
  const erinnerung = frage.feld === "personen" && PERSOENLICHE_BENACHRICHTIGUNG.includes(frage.prop);
  const titel = frage.feld === "personen"
    ? `${persoenlich ? "Anzeigeeinstellung" : erinnerung ? "Benachrichtigungseinstellung" : "Stammdaten"} von ${name}: ${eigen}`
    : `${b(frage.feld, null)}: ${name} – ${eigen}`;
  return { titel, meins: eigenschaftText(frage.prop, frage.meins, frage.meinsDa), fremd: eigenschaftText(frage.prop, frage.fremd, frage.fremdDa),
    hinweis: persoenlich ? "Betrifft nur die Darstellung, keine Personaldaten."
      : erinnerung ? "Betrifft nur Erinnerungen an diese Person, keine Personaldaten." : "" };
}

/**
 * Lesbare Beschreibung einer Frage: „Einteilung von Vorname Nachname am 14.08.2026: du F, inzwischen N".
 * @param {any} frage  Eintrag aus zustand.konflikte
 * @param {any} m      lokaler Betrieb (für Namen von Personen und Dienstarten)
 * @param {(feld: string, prop?: string|null) => (string|null|undefined)} [bezeichne]  Anzeigename eines Kernfelds (mit
 *   `prop`: einer Eigenschaft eines Eintrags, für Eintragsfragen); kommt von der
 *   Oberfläche (Teil 2). Diese Logikschicht kennt keine Feldbezeichnungen; ohne Angabe steht der Schlüssel da.
 */
export function frageText(frage, m, bezeichne) {
  if (frage.art === "eintrag") return eintragText(frage, m, bezeichne);
  if (frage.art === "kern") {
    const b = typeof bezeichne === "function" ? bezeichne(frage.feld) : null;
    const name = typeof b === "string" && b ? b : frage.feld;
    return { titel: `Stammdaten: ${name}`, meins: "deine Fassung", fremd: "die inzwischen gespeicherte Fassung",
      hinweis: "Das ganze Feld wird ersetzt. Wählst du die andere Fassung, gehen deine Änderungen in diesem Feld verloren." };
  }
  const [pid, datum] = frage.k.split("|");
  const p = Array.isArray(m && m.personen) ? m.personen.find((x) => x && String(x.id) === pid) : null;
  const wer = p ? [p.vorname, p.nachname].filter(Boolean).join(" ") || pid : pid;
  /* Stempel kommen als Frage nur aus dem Rückfall auf den Voll-PUT (vollVorbereiten). */
  const was = frage.feld === "erfassung" ? "Ist-Zeit" : frage.feld === "einstempeln" ? "Stempel" : "Einteilung";
  return { titel: `${was} von ${wer} am ${DATUM(datum)}`, meins: zellwertText(frage.feld, frage.meins, m),
    fremd: zellwertText(frage.feld, frage.fremd, m), hinweis: "" };
}
