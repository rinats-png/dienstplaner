import { getStore } from "./ablage.mjs";
import { ereignis } from "./gesund-zaehler.mjs";
import { createHash, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { BlockList, isIP } from "node:net";
import { fehlerBereinigen } from "./fehlertext.mjs";

/* ==========================================================================
   SCHUTZ UND PROTOKOLL

   Ohne Bremse lässt sich der Anmeldeendpunkt millionenfach aufrufen. Ein
   Zugangscode hat drei Blöcke aus je vier Zeichen eines 26er-Alphabets —
   das sind rund 5·10^16 Möglichkeiten. Klingt viel, ist es auch. Aber ohne
   Begrenzung kann jemand mit tausend Versuchen je Sekunde systematisch
   suchen, und schon ein einziger Treffer öffnet einen ganzen Betrieb.

   Die Grenzen sind bewusst unterschiedlich: Anmelden ist streng, Lesen und
   Schreiben großzügig. Ein Planer, der einen Monatsplan durchklickt, darf
   nicht ausgebremst werden.
   ========================================================================== */

const takt = () => getStore({ name: "centric-takt", consistency: "strong" });
const spur = () => getStore({ name: "centric-spur" });

const kurz = (s) => createHash("sha256").update(String(s)).digest("hex").slice(0, 16);

/* --------------------------------------------------------------------------
   DAS KÜRZEL EINER ADRESSE (T-04, Zusatzbefund Z-01)

   Bisher war das Kürzel einer IP-Adresse ein ungesalzener SHA-256, auf 64 Bit
   gekürzt. Bei IPv4 (2^32 Adressen) lässt sich das in Minuten durchprobieren —
   das Kürzel war damit praktisch die Adresse. Jetzt: HMAC-SHA256 mit einem
   Schlüssel, der per HKDF aus dem vorhandenen Servergeheimnis CENTRIC_PFEFFER
   abgeleitet wird (eigener Zweck „centric-ip-kuerzel“, Domänentrennung wie
   zweifaktor.mjs/modulschreibwege.mjs) — kein neues Geheimnis, keine neue
   Umgebungsvariable. Ohne den Pfeffer ist das Kürzel nicht nachrechenbar.

   Gleiche Adresse → gleiches Kürzel (solange der Pfeffer gleich bleibt): Die
   Bremse zählt weiter je Herkunft. Umstellung/Pfefferwechsel: Bestehende
   Zähler, Sperren und Stufen in centric-takt laufen unter den alten Schlüsseln
   aus (Fenster bzw. Sperrdauer) und treffen keine neue Anfrage — niemand wird
   dadurch ausgesperrt, die Zählung beginnt einmalig neu. Alte Spurzeilen
   (centric-spur) behalten ihr altes Kürzel, bis die Spur nach ihrer Frist
   gelöscht wird (Datenschutzlauf; im Modus „vorschau“ noch nicht);
   verglichen wird dort nichts Sicherheitsrelevantes (nur die Lage zählt
   gleiche Kennungen).

   Ohne Pfeffer (Entwicklung/Prüfungen) bleibt es beim bisherigen SHA-256:
   fail-safe für die Bremse (sie zählt weiter, nichts fällt offen), aber das
   Kürzel ist dann nur pseudonym und für IPv4 rückführbar. In der Auslieferung
   ist der Pfeffer Pflicht (BEREITSTELLUNG, Einrichtungswarnung) — hier wird
   nichts abgeschwächt: mit Pfeffer immer HMAC, nie ein Rückfall.
   Nur Adressen laufen hierüber; Sitzungs-, Raum- und Codekennungen
   (kurz von Zufallswerten bzw. schon gepfefferten Prüfwerten) bleiben
   unverändert, weil sie teils persistent verglichen werden (raumKennung).
   -------------------------------------------------------------------------- */

/** @type {{ pfeffer: string, schluessel: Buffer } | null} */
let ipSchluesselMerk = null;
/** @type {Buffer | null} */
let ipNotSchluessel = null;

/** Der Schlüssel der Adresskürzel aus CENTRIC_PFEFFER, oder null ohne Pfeffer.
    @returns {Buffer | null} */
function ipSchluessel() {
  const p = String(process.env.CENTRIC_PFEFFER ?? "").trim();
  if (!p) return null;
  if (ipSchluesselMerk && ipSchluesselMerk.pfeffer === p) return ipSchluesselMerk.schluessel;
  const schluessel = Buffer.from(hkdfSync("sha256", Buffer.from(p), Buffer.from("centric-ip-kuerzel"),
    Buffer.from("ip-kuerzel-v1"), 32));
  ipSchluesselMerk = { pfeffer: p, schluessel };
  return schluessel;
}

/** Das Kürzel einer Adresse (16 Hex): mit Pfeffer HMAC; in Produktion ohne Pfeffer prozesslokaler CSPRNG-HMAC (nie ungesalzener SHA-256), sonst der alte Hash.
    @param {string} adresse */
export function adressKuerzel(adresse) {
  const k = ipSchluessel();
  if (!k) {
    if (String(process.env.NODE_ENV || "").trim().toLowerCase() === "production") {
      if (!ipNotSchluessel) ipNotSchluessel = randomBytes(32);
      return createHmac("sha256", ipNotSchluessel).update(String(adresse)).digest("hex").slice(0, 16);
    }
    return kurz(adresse);
  }
  return createHmac("sha256", k).update(String(adresse)).digest("hex").slice(0, 16);
}

/* --------------------------------------------------------------------------
   MEHRDIMENSIONAL ZÄHLEN

   Eine einzige Kennung reicht nicht. Wer über hundert Mobilfunkadressen
   angreift, umgeht eine reine Adressbremse mühelos — jede Adresse bleibt
   unter der Grenze, die Summe ist trotzdem ein Angriff.

   Deshalb wird jeder Versuch gegen drei Zähler gehalten:

     Herkunft — die Adresse oder Sitzung, wie bisher
     Ziel     — auf welchen Betrieb gezielt wird
     Gesamt   — wie viele Fehlversuche der Dienst insgesamt sieht

   Reißt einer davon, wird gebremst. Die Zähler haben verschiedene Grenzen:
   ein einzelner Betrieb verträgt mehr Fehlversuche als eine einzelne
   Adresse, und der Dienst insgesamt mehr als ein Betrieb.
   -------------------------------------------------------------------------- */

/* --------------------------------------------------------------------------
   ZÄHLEN OHNE ZÄHLER

   Ein Blob je Versuch, benannt mit Zufall. Gezählt wird durch Auflisten des
   Präfixes. Das kostet einen Listenaufruf statt eines Lesevorgangs und ist
   dafür unter Nebenläufigkeit korrekt — was bei einer Bremse der ganze Zweck
   ist.

   Aufgeräumt wird beiläufig: Einträge tragen ihr Zählfenster im Namen, und
   alte Fenster werden beim Entlasten und gelegentlich beim Zählen entfernt.
   -------------------------------------------------------------------------- */

/* --------------------------------------------------------------------------
   PROZESSLOKALE SPERRE

   Der Blob-Weg kann einen gleichzeitigen Schwarm nicht begrenzen — gemessen
   kamen mit Zählen-dann-Schreiben 55 von 60 parallelen Versuchen durch, mit
   Schreiben-dann-Zählen 49. Das ist keine Frage des Schlüssellayouts,
   sondern der fehlenden atomaren Operation.

   Was ohne Fremddienst hilft: Innerhalb eines Prozesses ist JavaScript
   einfädig. Ein Zähler im Speicher wird also nicht zerrissen, und ein
   Anfragebündel landet in der Praxis auf wenigen Instanzen. Das ersetzt
   keinen echten Zähler, senkt den Schlupf aber deutlich und kostet nichts.

   Bewusst kein Ersatz für atomarZaehlen(): Wer mehrere Instanzen hat,
   braucht den Fremddienst. Diese Sperre ist die Untergrenze, nicht das Ziel.
   -------------------------------------------------------------------------- */
const lokal = new Map();

/** W38: Schlüssel der Prozesskarten `lokal` und `not` werden gekappt (Speicher-DoS durch überlange, vom Aufrufer
    beeinflusste Kennungen). Kurze Schlüssel bleiben unverändert; lange behalten ihr Präfix (startsWith-Löschungen) und
    bekommen einen Hash des Ganzen als Suffix, damit verschiedene lange Schlüssel nicht kollidieren. */
export const SCHLUESSEL_MAX = 200;
export function schluesselKappen(k) {
  const t = String(k);
  return t.length <= SCHLUESSEL_MAX ? t : `${t.slice(0, 120)}~${createHash("sha256").update(t).digest("hex").slice(0, 32)}`;
}

/* --------------------------------------------------------------------------
   GLEITENDES FENSTER

   Ein festes Fenster beginnt an jeder Grenze bei null. Liegt die Grenze
   mitten in einer Versuchsreihe, gehen bis zu zweimal so viele Versuche
   durch, wie die Grenze nennt — belegt im CI-Lauf 41493388310: vierzehn
   Fehlversuche nacheinander, keine Sperre.

   Deshalb zählt das vorige Fenster anteilig mit: voll am Anfang des
   laufenden Fensters, gar nicht mehr an seinem Ende. Bei gleichmäßigem
   Aufkommen ist das genau die Rate; an der Grenze kann nichts mehr doppelt
   durchgehen. Die Grenzwerte selbst bleiben unverändert.

   W118: Die Gewichtung war nur eine Näherung. Direkt nach einer vollen
   Stunde zählten drei Versuche von 10:59 nur noch als 2,99, und ein vierter
   ging durch. Umgekehrt zählten Versuche, die älter als ein Fenster waren,
   noch anteilig mit. Ablage und Prozessspeicher zählen deshalb jetzt genau:
   Jeder Vermerk trägt seinen Zeitstempel, und gezählt wird, was in den
   letzten `fenster` Sekunden liegt (imFenster). Damit gilt die Grenze in
   jedem gleitenden Fenster, nicht strenger und nicht lockerer. Die festen
   Fenster bleiben nur als Ordnung der Schlüssel (Aufräumen, Leeren).
   Gewichtet rechnen weiter nur der atomare Fremddienst (INCR kennt keine
   Zeitstempel; Vorgabe aus) und die Notbremse im Speicher.
   -------------------------------------------------------------------------- */

/** Lage eines Zeitpunkts in Fenstern von `fensterSekunden`. */
function fensterLage(ms, fensterSekunden) {
  const p = fensterSekunden * 1000;
  const index = Math.floor(ms / p);
  return { index, anteil: (ms - index * p) / p, ende: (index + 1) * p };
}

/** Gleitender Stand aus laufendem und vorigem Fenster. */
const gewichtet = (laufend, vorig, anteil) => laufend + vorig * (1 - anteil);

/** Vermerkt einen Versuch im Speicher. `bis`: bis wann der Eintrag gebraucht wird —
    das Ende des NÄCHSTEN Fensters, weil er dort noch als „voriges“ zählt. */
function lokalZaehlen(schluessel, bis) {
  schluessel = schluesselKappen(schluessel);
  const jetzt = Date.now();
  const eintrag = lokal.get(schluessel);
  if (!eintrag || eintrag.bis < jetzt) {
    lokal.set(schluessel, { zeiten: [jetzt], bis });
    /* Beiläufig aufräumen, damit die Karte nicht wächst. */
    if (lokal.size > 500) {
      for (const [k, v] of lokal) if (v.bis < jetzt) lokal.delete(k);
    }
    return jetzt;
  }
  eintrag.zeiten.push(jetzt);
  if (eintrag.zeiten.length > LOKAL_ZEITEN_MAX) eintrag.zeiten.splice(0, eintrag.zeiten.length - LOKAL_ZEITEN_MAX);
  return jetzt;
}

/** Zeitstempel eines Speichereintrags, ohne zu zählen. */
function lokalZeiten(schluessel) {
  schluessel = schluesselKappen(schluessel);
  const eintrag = lokal.get(schluessel);
  return eintrag && eintrag.bis >= Date.now() ? eintrag.zeiten : [];
}

/**
 * Genaues gleitendes Fenster (W118): Wie viele Zeitstempel liegen in den letzten `fensterSekunden` vor `jetztMs`, und
 * wann ist wieder Platz? `wartet` (Sekunden, aufgerundet, mindestens 1): bis so viele Versuche herausgefallen sind,
 * dass der Stand unter `grenze` liegt. Unlesbare Zeitstempel (NaN) zählen mit — im Zweifel gezählt, nie still offen.
 * @param {number[]} zeiten @param {number} jetztMs @param {number} fensterSekunden @param {number} grenze
 */
function imFenster(zeiten, jetztMs, fensterSekunden, grenze) {
  const ab = jetztMs - fensterSekunden * 1000;
  const drin = zeiten.filter((t) => !(t <= ab)).map((t) => (Number.isFinite(t) ? t : jetztMs)).sort((a, b) => a - b);
  const n = drin.length;
  const raus = n - grenze;   // so viele müssen herausfallen, damit der Stand unter der Grenze liegt
  const wartet = raus >= 0 && raus < n ? Math.max(1, Math.ceil((drin[raus] + fensterSekunden * 1000 - jetztMs) / 1000)) : fensterSekunden;
  return { n, wartet };
}

/* Ein Ausfall der Ablage soll auffallen, aber das Serverprotokoll nicht
   fluten: höchstens eine Meldung je Art und Minute. */
const ausfallGemeldet = new Map();
function ausfallMelden(art, fehler) {
  ereignis("bremse-ausfall");   // Fehlerzählung für /gesund (WP-05), jeder Ausfall
  const jetzt = Date.now();
  if ((ausfallGemeldet.get(art) || 0) > jetzt - 60000) return;
  ausfallGemeldet.set(art, jetzt);
  console.error(`bremse-ausfall (${art}): ${fehler} — zähle im Prozessspeicher weiter`);
}

/* --------------------------------------------------------------------------
   ATOMARER ZÄHLER, WENN VORHANDEN

   Die Dateiablage kennt kein bedingtes Schreiben. Damit lässt sich darauf
   kein Zähler bauen, der einem parallelen Schwarm standhält; gemessen kamen
   55 von 60 gleichzeitigen Versuchen durch, obwohl die Grenze bei 8 liegt.
   Der prozesslokale Zähler (lokalZaehlen) fängt das im Container ab, solange
   es nur einen Prozess gibt.

   Wer die Lücke schließen will, hinterlegt einen Redis-Dienst mit
   HTTP-Schnittstelle (Upstash und Vergleichbare, kostenfreie Stufe genügt):

     REDIS_REST_URL    https://<kennung>.upstash.io
     REDIS_REST_TOKEN  <Token>

   Dann läuft das Zählen über INCR und ist verlässlich. Fehlen die Angaben,
   greift der Blob-Weg — schwächer, aber betriebsfähig. Ein Ausfall des
   Dienstes bremst die Anwendung nicht: Wir fallen still zurück.
   -------------------------------------------------------------------------- */
async function atomarZaehlen(schluessel, vorigSchluessel, fensterSekunden) {
  const url = process.env.REDIS_REST_URL;
  const token = process.env.REDIS_REST_TOKEN;
  if (!url || !token) return null;
  try {
    const basis = String(url).replace(/\/+$/, "");
    const k = encodeURIComponent(`centric:takt:${schluessel}`);
    const kv = encodeURIComponent(`centric:takt:${vorigSchluessel}`);
    /* Ein Aufruf für alles: hochzählen, Ablauf setzen, voriges Fenster lesen. */
    const a = await fetch(`${basis}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify([["INCR", k], ["EXPIRE", k, String(fensterSekunden * 2)], ["GET", kv]]),
      signal: AbortSignal.timeout(1500),
    });
    if (!a.ok) return null;
    const d = await a.json();
    const n = Array.isArray(d) && d[0] && Number(d[0].result);
    if (!Number.isFinite(n)) return null;
    const v = Array.isArray(d) && d[2] ? Number(d[2].result) : 0;
    return { laufend: n, vorig: Number.isFinite(v) ? v : 0 };
  } catch {
    /* Zeitüberschreitung oder Ausfall: lieber der schwächere Weg als keiner. */
    return null;
  }
}

/** Laufende (noch nicht auf der Platte abgeschlossene) Vermerke je Zählpräfix (`art:ziel:...`, `art:gesamt`).
    Schlüssel → Zeitpunkt (ms). Verhindert sowohl Überschreitungen bei Gleichzeitigkeit (TOCTOU zwischen Auflisten und
    Schreiben) als auch Doppeltzählung bei gestaffelten Anfragen (ein Schlüssel wird nur gezählt, wenn er im Auflisten
    noch nicht steht). */
const schwebend = new Map();

/** Prozesslokale Sperren (`art:kennung` → `{ bis, stufe }`). Verhindert, dass gleichzeitige Aufrufe nach dem Lesen
    von `sperre:` die frisch gesetzte Sperre durch `zaehlerLeeren()` umgehen oder die Sperrstufe mehrfach erhöhen. */
const lokalGesperrt = new Map();

function lokalSperreLesen(basis, jetzt) {
  const k = schluesselKappen(basis);
  const e = lokalGesperrt.get(k);
  if (!e) return null;
  if (e.bis <= jetzt) { lokalGesperrt.delete(k); return null; }
  return e;
}

function lokalSperreSetzen(basis, eintrag) {
  lokalGesperrt.set(schluesselKappen(basis), eintrag);
  if (lokalGesperrt.size > 500) {
    const jetzt = Math.floor(Date.now() / 1000);
    for (const [k, v] of lokalGesperrt) if (v.bis <= jetzt) lokalGesperrt.delete(k);
  }
}

function neuerVermerk(praefix, jetztMs = Date.now()) {
  const marke = `${jetztMs.toString(36)}${randomBytes(6).toString("hex")}`;
  return { schluessel: `v:${praefix}:${marke}`, zeit: markeZeit(marke) };
}

/** Wie viele Versuche liegen unter `basis` im laufenden und im vorigen
    Fenster? Ein Listenaufruf für beide; liefert zusätzlich die gesehenen
    Schlüssel für die deduplizierte Einrechnung laufender Vermerke. Wirft bei
    einem Fehler der Ablage — still null zu zählen hieße, die Bremse unbemerkt
    zu öffnen. */
async function versucheListe(s, basis, fenster) {
  const praefix = `v:${basis}:`;
  const { blobs } = await s.list({ prefix: praefix });
  const laufend = `${fenster}:`, vorig = `${fenster - 1}:`;
  /** @type {number[]} */
  const zeiten = [];
  /** @type {Set<string>} */
  const gesehen = new Set();
  for (const b of blobs) {
    const rest = b.key.slice(praefix.length);
    const glied = rest.startsWith(laufend) ? laufend : rest.startsWith(vorig) ? vorig : null;
    if (glied) {
      gesehen.add(b.key);
      zeiten.push(markeZeit(rest.slice(glied.length)));
    }
  }
  return { zeiten, gesehen };
}

async function versucheZaehlen(s, basis, fenster) {
  return (await versucheListe(s, basis, fenster)).zeiten;
}

/** Ziel- oder Gesamtgrenze prüfen und bei freiem Platz sofort synchron reservieren (GLEICHZEITIG_DICHT).
    Ein bereits im Auflisten sichtbarer schwebender Schlüssel wird nicht doppelt gezählt. */
async function dimensionZaehlen(s, basis, fensterIndex, fensterSekunden, versuche, jetztMs) {
  const { zeiten, gesehen } = await versucheListe(s, basis, fensterIndex);
  const offene = schwebend.get(basis);
  if (offene) {
    for (const [key, zeit] of offene) {
      if (!gesehen.has(key)) zeiten.push(zeit);
    }
  }
  const z = imFenster(zeiten, jetztMs, fensterSekunden, versuche);
  if (z.n >= versuche) return { frei: false, wartet: z.wartet };
  const vermerk = neuerVermerk(`${basis}:${fensterIndex}`, jetztMs);
  let gruppe = offene;
  if (!gruppe) {
    gruppe = new Map();
    schwebend.set(basis, gruppe);
  }
  gruppe.set(vermerk.schluessel, vermerk.zeit);
  try {
    await s.setJSON(vermerk.schluessel, 1);
    return { frei: true, schluessel: vermerk.schluessel };
  } finally {
    gruppe.delete(vermerk.schluessel);
    if (gruppe.size === 0) schwebend.delete(basis);
  }
}

/** Zeitstempel aus der Marke eines Vermerks (versuchVermerken: Millisekunden zur Basis 36, dann 12 Hexzeichen Zufall).
    Unlesbar: NaN (zählt in imFenster mit). */
const markeZeit = (marke) => (marke.length > 12 ? parseInt(marke.slice(0, -12), 36) : NaN);

/** Einen Versuch vermerken. Der Zufall im Namen verhindert Kollisionen.
    Wirft bei einem Fehler der Ablage (siehe bremse()). */
async function versuchVermerken(s, praefix) {
  const { schluessel } = neuerVermerk(praefix);
  await s.setJSON(schluessel, 1);
  return schluessel;
}

/* Alte Fenster wegräumen. Die Schlüssel tragen ihr Fenster im Namen, also
   lässt sich das ohne Zeitstempel entscheiden. Beiläufig statt per Zeitplan:
   ein eigener Ablauf wäre Aufwand ohne Gewinn. */
async function alteFensterRaeumen(s, art, fensterJetzt) {
  try {
    const { blobs } = await s.list({ prefix: `v:${art}:` });
    for (const b of blobs) {
      /* v:<art>:<kennung>:<fenster>:<marke> — das Fenster ist das
         vorletzte Glied. */
      const teile = b.key.split(":");
      const f = Number(teile[teile.length - 2]);
      if (Number.isFinite(f) && f < fensterJetzt - 1) await s.delete(b.key).catch(() => {});
    }
  } catch { /* egal */ }
}

/** Alle Versuche unter einem Präfix entfernen. */
async function versucheLoeschen(s, praefix) {
  try {
    const { blobs } = await s.list({ prefix: `v:${praefix}:` });
    for (const b of blobs) await s.delete(b.key).catch(() => {});
  } catch { /* egal */ }
}

/** Atomare Zähler löschen, falls ein Fremddienst hinterlegt ist. */
async function atomarLoeschen(schluesselListe) {
  const url = process.env.REDIS_REST_URL;
  const token = process.env.REDIS_REST_TOKEN;
  if (!url || !token) return;
  try {
    const basis = String(url).replace(/\/+$/, "");
    await fetch(`${basis}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(schluesselListe.map((k) => ["DEL", encodeURIComponent(`centric:takt:${k}`)])),
      signal: AbortSignal.timeout(1500),
    });
  } catch { /* Ausfall: Die Schlüssel laufen über EXPIRE ab. */ }
}

/** Zählstand einer Kennung leeren — Speicher, Ablage und atomarer Zähler,
    laufendes und voriges Fenster. Für entlasten() und beim Sperren. */
async function zaehlerLeeren(s, art, kennung, fenster) {
  const laufend = `${art}:${kennung}:${fenster}`;
  const vorig = `${art}:${kennung}:${fenster - 1}`;
  lokal.delete(schluesselKappen(laufend));
  lokal.delete(schluesselKappen(vorig));
  /* Alle Fenster dieser Kennung — der Doppelpunkt am Ende des Präfixes
     (versucheLoeschen) trennt sie von längeren Kennungen. */
  await versucheLoeschen(s, `${art}:${kennung}`);
  await atomarLoeschen([laufend, vorig]);
}

/**
 * Höchstzahl gemerkter Zeitstempel je Speichereintrag (W118/W119): Gezählt wird nur bis über die Grenze; mehr braucht
 * niemand, und im Ausfall der Ablage (ohne Sperre) wächst die Liste so nicht ohne Ende. Abgeleitet aus den Grenzen je
 * Herkunft: höchste Grenze plus Puffer, mindestens 1024 — eine höhere Grenze hebt die Kappung mit.
 * @param {Record<string, {versuche: number}>} grenzen
 */
export function lokalZeitenMax(grenzen) {
  const hoechste = Math.max(0, ...Object.values(grenzen).map((g) => (Number.isFinite(g?.versuche) ? g.versuche : 0)));
  return Math.max(1024, hoechste + 64);
}

/** Die Zahlen der Art `zugaenge`; R-A2-1 übernimmt sie unverändert für Einladen und Zurückziehen (siehe GRENZEN). */
const ZUGAENGE_ZAHLEN = Object.freeze({ versuche: 10, fenster: 600, sperre: 1800, steigend: true, max: 86400,
  failClosed: true });

/** Grenzen je Endpunkt: wie viele Versuche in wie vielen Sekunden. */
export const GRENZEN = {
  /* steigend: die Sperre verdoppelt sich mit jeder Wiederholung
     failClosed: Lässt sich der Sperreintrag wegen eines Plattenfehlers
       nicht lesen, gilt die Kennung als gesperrt — eine Langzeitsperre darf
       nicht übergangen werden. Nur für Arten, bei denen es um Raten,
       Anlegen oder Versand geht. Alle anderen zählen dann degradiert im
       Speicher weiter, damit ein Fehler im Zählerstore nicht die ganze
       Anwendung lahmlegt (bremse()). */
  anmelden:   { versuche: 8,   fenster: 300,  sperre: 300,  steigend: true, max: 7200, failClosed: true, stufeVerfall: 3600 },
  /* ABN-S2-b (docs/acc45/SICHERHEITSBEWERTUNG-ABN-A2-S2.md §4.5): Einlösen einer Einladung (/api/einladung/annehmen)
     zählt in einer EIGENEN Art, nicht mehr in `anmelden`. Je Herkunft dieselben Zahlen wie das Anmelden (ohne Sitzung
     erreichbar, also eine Ratefläche, auch wenn das Token mit 256 Bit nicht ratbar ist), aber eigene Zähler: Eine Flut
     falscher Zugangscodes sperrt das Einlösen nicht mehr, und eine Flut gegen das Einlösen füllt weder die Herkunft
     noch `anmelden:gesamt`. Die Gesamtgrenze steht in WEITERE (EINLADUNG_ANNEHMEN_GESAMT). */
  "einladung-annehmen": { versuche: 8, fenster: 300, sperre: 300, steigend: true, max: 7200, failClosed: true,
    stufeVerfall: 3600 },
  demo:      { versuche: 20,  fenster: 300,  sperre: 300,  failClosed: true },
  /* W38: GET /api/demos (Auflisten) zählt getrennt von POST /api/demo (Einlösen), damit Listenaufrufe das Öffnen nicht sperren. */
  demos:     { versuche: 60,  fenster: 300,  sperre: 60,   failClosed: true },
  einrichten: { versuche: 5,   fenster: 600,  sperre: 1800, steigend: true, max: 86400, failClosed: true },
  zugaenge:   { ...ZUGAENGE_ZAHLEN },
  /* Eigener Zähler für Raumlöschungen (/api/raum-loeschen) mit identischen Zahlen wie `zugaenge`:
     Das Aufräumen von Prüfräumen verbraucht damit nicht das Zugangs-/Sperrkontingent des Betreibers. */
  "raum-loeschen": { ...ZUGAENGE_ZAHLEN },
  /* Bloßes Ansehen der Zugänge eines Raums (/api/zugaenge-uebersicht) zählt nicht in `zugaenge`: Dort bleiben nur
     ausstellende, zurückziehende und löschende Vorgänge. Die Übersicht liefert keine Codes und keine Prüfsummen. */
  "zugaenge-lesen": { versuche: 60, fenster: 600, sperre: 600, steigend: true, max: 86400, failClosed: true },
  /* R-A2-1 (docs/acc45/SICHERHEITSBEWERTUNG-ABN-A2-S2.md §3.5): Einladen und Zurückziehen durch die Leitung zählen
     nicht mehr in `zugaenge` und damit nicht mehr in dessen installationsweiter Gesamtgrenze (WEITERE.zugaenge), die
     jetzt nur noch die Betreiberwege speisen. Dieselben Zahlen wie `zugaenge` — keine neue Grenze, nur getrennte Zähler:
       einladung           Ausstellen je RAUM (kennung), jeder Aufruf nach der Rollenprüfung (wie bisher `zugaenge`).
       einladung-nachweis  nur Aufrufe MIT Nachweis (Zugangscode, Passwort, Code aus der App), je Raum; trägt die
                           installationsweite Rategrenze WEITERE["einladung-nachweis"]. Ein stimmender Nachweis nimmt
                           seinen Gesamtvermerk zurück (vermerkeZuruecknehmen): Dort bleiben nur Fehlversuche.
       zugang-sperren      Zurückziehen durch die Leitung je BETRIEB (kennungBetrieb), OHNE installationsweite Grenze —
                           ein sicherheitskritischer Widerruf hängt nicht davon ab, was andere Betriebe tun. */
  einladung:            { ...ZUGAENGE_ZAHLEN },
  "einladung-nachweis": { ...ZUGAENGE_ZAHLEN },
  /* ABN-A2-Folge: zusätzlicher Rateschutz je Person/Konto neben dem unveränderten Raumzähler `einladung-nachweis`
     (schützt Passwort/Faktor einer Kontositzung raumübergreifend, keine Gesamtgrenze). */
  "einladung-nachweis-person": { ...ZUGAENGE_ZAHLEN },
  /* ABN-A2-Folge (Vorschlagswerte aus PR #277): zusätzliche fail-closed Kontingente je Person und je Betrieb,
     ohne die bestehende Raumgrenze `einladung` (10/600 s) aufzuweichen. */
  "einladung-ausstellen": { versuche: 30, fenster: 600, sperre: 600, failClosed: true },
  "einladung-betrieb":    { versuche: 40, fenster: 600, sperre: 600, failClosed: true },
  "zugang-sperren":     { ...ZUGAENGE_ZAHLEN },
  lesen:      { versuche: 300, fenster: 60,   sperre: 60 },
  /* Abrufe eines Kalender-Feeds je GEHEIMNIS (WP-47b). Eigene Art, damit ein
     Kalender-Abruf nicht das Lesen der Anwendung bremst und umgekehrt. 30 je
     Minute liegt am oberen Ende der Spanne 12–30; ein Kalenderprogramm fragt
     alle paar Minuten. Fail closed: Ein Plattenfehler am Sperreintrag sperrt
     das Geheimnis, statt es ungezählt durchzulassen (offene Frage: docs/acc45/
     wp-kleinpakete-fragen.md, Feed-Grenze 12 oder 30). */
  feed:       { versuche: 30,  fenster: 60,   sperre: 60, failClosed: true },
  /* Abrufe eines Kalender-Feeds je HERKUNFT (WP-47b, Frage 11): Wer viele
     verschiedene, auch unbekannte Geheimnisse abruft, legt sonst je Geheimnis
     einen Zähler an. 120 je Minute trägt hinter einem Firmenanschluss einige
     hundert Kalender (je einer fragt alle paar Minuten) und deckelt das
     Wachstum der Ablage. Fail closed wie die Feed-Bremse. */
  "feed-herkunft": { versuche: 120, fenster: 60, sperre: 60, failClosed: true },
  /* Bestandsabrufe je PERSON (WP-47b, Review 1): ein Gerät, das bei jedem Start
     und jeder Stempelquittung liest, sperrt nur sich selbst. */
  bestandlesen: { versuche: 300, fenster: 60, sperre: 60 },
  /* Bytegrenze je RAUM für Bestandsabrufe (Review 1): kurze Sperre, fail closed.
     Ein Plattenfehler am Sperreintrag sperrt den Raum kurz, nie stumm frei. */
  "lesen-raum": { versuche: 300, fenster: 60, sperre: 15, failClosed: true },
  /* Anteil EINER Person an der Raumgrenze (Härtung 11.12.2026): höchstens die Hälfte (lesenAnteilGrenze) je Fenster.
     Gezählt vor der Raumgrenze; was hier abgewiesen wird, zählt im Raum nicht mit. Die Sperre dauert so lang wie das
     Fenster (60 s): Nach einer Sperre wird der Zähler geleert, eine kürzere Sperre ließe eine Person, die Retry-After
     befolgt, mehr als die Hälfte je Minute lesen. Damit erreicht eine Person allein die Raumgrenze nicht, und die übrigen
     Personen des Raums lesen weiter. Gezählt im Prozessspeicher (lastbremse): kein Schreibvorgang je Abruf. */
  "lesen-raum-anteil": { versuche: 150, fenster: 60, sperre: 60 },
  /* Eigene Arten (Review 2): Vollausgabe mit Sicherungsschlüssel und die
     Betriebsrat-Auswertung dürfen nicht über dieselbe Sperre wie der Bestand laufen. */
  vollausgabe: { versuche: 300, fenster: 60, sperre: 60 },
  auswertung:  { versuche: 300, fenster: 60, sperre: 60 },
  schreiben:  { versuche: 120, fenster: 60,   sperre: 60 },
  /* Teilspeicherung (WP-48.3, POST /api/bestand/teile): eigene Art wie schreiben — je Aufruf kostet
     Stufe 1 serverseitig noch O(Bestand), deshalb dieselbe Grenze, aber getrennt gezählt. */
  teile:      { versuche: 120, fenster: 60,   sperre: 60 },
  /* Löschlauf der Leitung (WP-48.4, POST /api/loeschlauf): selten gebraucht (Vorschau, dann Ausführung), je Lauf
     O(Bestand) unter der Raumsperre — eine knappe eigene Grenze statt des Schreibbudgets. */
  loeschlauf: { versuche: 10,  fenster: 60,   sperre: 60 },
  /* Einrichtungszugriff-Uploads (POST /api/einrichtungszugriff/personal|schichtplan, bis 2 MB CSV/JSON):
     eigene Grenze je Sitzungsidentität, failClosed bei Ausfall der Zählerablage. */
  "einrichtungszugriff-upload": { versuche: 20, fenster: 60, sperre: 60, failClosed: true },
  /* Objektbericht (WP-19.3 M-OB1, GET /api/objektbericht): je Aufruf rechnet der Server über den Zeitraum und den Betrieb —
     eine knappe eigene Grenze, getrennt vom Bestandsabruf gezählt (Rechenaufwand begrenzen). */
  objektbericht: { versuche: 20, fenster: 60, sperre: 60 },
  /* Stempeln (WP-47). Eigene Arten, damit eine Stempelspitze weder die
     Planung (schreiben) blockiert noch von ihr gebremst wird.
       stempeln        je PERSON: niemand stempelt zehnmal in der Minute; ein
                       Gerät, das es trotzdem tut (Schleife, Wiederholung),
                       verbraucht nur sein eigenes Kontingent.
       stempeln-raum   je Raum als Schutz der Rechenleistung, nicht des
                       Missbrauchs: Wert nach Betriebsgröße (stempelDeckel).
     Die Sperre ist kurz (je 15 s) und nicht steigend — wer Retry-After
     befolgt, kommt wieder durch. 15 s je Person (Review-Auflage M4, vorher
     30 s): Die Oberfläche wartet je Wiederholung höchstens 15 s (plus
     Streuung, speicher.js) — eine längere Sperre hätte ihre Wiederholung
     sicher ins Leere laufen lassen. */
  stempeln:   { versuche: 10,  fenster: 60,   sperre: 15 },
  "stempeln-raum": { versuche: 240, fenster: 60, sperre: 15 },
  /* Gelungene Anmeldungen je Betrieb als reine Lastbremse (WP-47). Anders als
     die Fehlversuchsgrenzen schützt sie nichts vor Raten — der Code war
     richtig —, sondern die Sitzungsablage vor einer Welle. 1000 je fünf
     Minuten tragen einen Betrieb von 2000 Personen, bei dem ein Drittel zum
     Schichtbeginn kommt (≈ 670). */
  "anmelden-erfolg": { versuche: 1000, fenster: 300, sperre: 60 },
  /* Gelungene Anmeldungen je CODE (Review-Auflage M1), geprüft VOR der Grenze
     je Betrieb: Ein Code-Inhaber mit einer Skriptschleife verbraucht nur sein
     eigenes Kontingent und sperrt den Betrieb nicht. Niemand meldet sich
     zwanzigmal in fünf Minuten neu an; die Sperre dauert ein ganzes Fenster,
     damit die Schleife auch über die Zeit nicht mehr als 20 je 5 min schafft. */
  "anmelden-code": { versuche: 20, fenster: 300, sperre: 300 },
  zustellen:  { versuche: 60,  fenster: 60,   sperre: 120 },
  /* E-9 Mailbestätigung (lib/mailbestaetigung.mjs) je Sitzung: Anfordern verschickt eine Mail — 5 je Stunde;
     Einlösen 10 je 10 Minuten (dazu höchstens 5 Fehlversuche je Code). */
  mailbestaetigung: { versuche: 5, fenster: 3600, sperre: 3600 },
  mailbestaetigen:  { versuche: 10, fenster: 600, sperre: 600 },
  /* Hilfe-Assistent (WP-I23): je PERSON; eine Frage ist eine Eingabe von Hand, 20 je Minute reichen weit. */
  hilfe:      { versuche: 20,  fenster: 60,   sperre: 60 },
  /* Änderungsübersicht (WP-I24): je PERSON; Anzeigen und Quittieren von Hand, 30 je Minute reichen weit. */
  planaenderungen: { versuche: 30, fenster: 60, sperre: 60 },
  /* Altplan-Vorschau (WP-I19): je PERSON; eine Tabelle von Hand, jede Anfrage prüft den Plan, 20 je Minute reichen weit. */
  altplanvorschau: { versuche: 20, fenster: 60, sperre: 60 },
  /* Altplan-Upload (F7B, W-P0A-F7B): je PERSON; Upload, Status und Löschen von Hand, fail-closed bei Störung der Bremse. */
  altplanupload: { versuche: 20, fenster: 60, sperre: 60, failClosed: true },
  /* Gespeicherte Altplan-Zuordnungen (ALT-06 § 5): je PERSON; Anlegen, Bearbeiten und Widerrufen von Hand, fail-closed. */
  altplanzuordnungen: { versuche: 30, fenster: 60, sperre: 60, failClosed: true },
  /* Einsatzauswertung (N08C): je PERSON; die Leitung ruft Person und Monat von Hand ab. */
  einsatzauswertung: { versuche: 60, fenster: 60, sperre: 60 },
  /* Zahlungsstatus- und Rabattabfragen (W19-P2-01): eigene Lesearten je Person/Sitzung statt stillem Durchfall. */
  zahlungsstatus: { versuche: 60, fenster: 60, sperre: 60 },
  rabatte:        { versuche: 60, fenster: 60, sperre: 60 },
  /* Mitbestimmungs-Workflow (PB-29): je PERSON; Anlegen, Vorlegen und Entscheiden von Hand, 30 je Minute reichen weit. */
  mitbestimmung: { versuche: 30, fenster: 60, sperre: 60 },
  /* Ausfall-Vorschlag (WP-I20): je PERSON; jede Anfrage rechnet die Ersatzsuche, von Hand ausgelöst, 20 je Minute reichen weit. */
  ausfallvorschlag: { versuche: 20, fenster: 60, sperre: 60 },
  erklaerer: { versuche: 30, fenster: 60, sperre: 60 },      // WP-I22: Erklären je Befund oder Planzelle, nur gerechnet
  governance: { versuche: 30, fenster: 60, sperre: 60 },      // WP-I36: Erklär- und Änderungsblatt, nur Lesen
  gutachten: { versuche: 20, fenster: 60, sperre: 60 },       // WP-I34: Plan-Gutachten, je Anfrage eine Monatsprüfung
  /* Nachrichten-Werkstatt (WP-I30) und Fragen an Daten (WP-I31): je PERSON; Eingaben von Hand, 20 je Minute reichen weit. */
  nachrichtenwerkstatt: { versuche: 20, fenster: 60, sperre: 60 },
  fragendaten: { versuche: 20, fenster: 60, sperre: 60 },
  /* Sicherungen je Betrieb: sechs je Stunde reichen für jedes „vorher
     sichern“ — und niemand verdrängt damit die Wiederherstellungspunkte. */
  sicherung:  { versuche: 6,   fenster: 3600, sperre: 3600 },
  /* Wiederherstellen ist der schwerste Eingriff: wenige je Stunde. */
  wiederherstellen: { versuche: 5, fenster: 3600, sperre: 3600 },
  /* Auskunft nach Art. 15 (WP-26): Jede liest das Protokoll der letzten
     30 Tage. Dreißig je Stunde und Betrieb reichen für jede Anfrage. */
  auskunft:   { versuche: 30,  fenster: 3600, sperre: 3600 },
  /* Selbstbedienung: drei Betriebe je Stunde. Ohne diese Bremse legt jemand
     über Nacht zehntausend Räume an, und die Kosten laufen mit. */
  starten:    { versuche: 3,   fenster: 3600, sperre: 3600, steigend: true, max: 86400, failClosed: true },
  /* Eine Registrierung kostet zunächst nichts — aber sie schickt eine Mail.
     Ohne Bremse wäre der Endpunkt ein Werkzeug, mit dem sich fremde
     Postfächer zuschütten lassen, und der Versanddienst rechnet mit. Fünf
     Versuche je Stunde und Herkunft reichen für jeden Tippfehler; die
     Sperre verdoppelt sich wie beim Anmelden. */
  registrierung: { versuche: 5, fenster: 3600, sperre: 3600, steigend: true, max: 86400,
    failClosed: true },
  /* E-10 Kontaktformular der Website (server/funktionen/kontakt.mjs): Jede Anfrage ist eine Mail an das Postfach
     des Betreibers. Fünf je Stunde und Herkunft reichen für Korrekturen; die Sperre verdoppelt sich. Fail closed:
     Ein Plattenfehler am Sperreintrag lässt niemanden ungezählt Post verschicken. Gesamtgrenze in WEITERE. */
  kontakt: { versuche: 5, fenster: 3600, sperre: 3600, steigend: true, max: 86400, failClosed: true },
  /* M02 Einmal-Quittung auf /danke.html: getrennter Zähler (nicht mit Mail-Verifizierung geteilt), fail-closed. */
  "kontakt-quittung": { versuche: 30, fenster: 600, sperre: 600, failClosed: true },
  /* Ein Bestätigungslink wird auch von Mailprogrammen vorab geladen und von
     Menschen mehrfach angeklickt. Deshalb großzügiger: Das Raten eines
     256-Bit-Tokens verhindert seine Länge, nicht diese Bremse. Sie hält nur
     jemanden auf, der es trotzdem versucht. */
  verifizieren: { versuche: 30, fenster: 600, sperre: 600, failClosed: true },
  /* Das erste Passwort setzen: Der Nachweis ist 256 Bit lang, also geht es
     nicht ums Raten. Gebremst wird, weil jeder Versuch einen scrypt-Durchlauf
     kostet — ohne Grenze wäre der Endpunkt ein Rechenzeitverbrenner. Zehn
     Versuche je zehn Minuten lassen Raum für Tippfehler in einer
     Passwortregel und nicht mehr. */
  "passwort-setzen": { versuche: 10, fenster: 600, sperre: 600, failClosed: true },
  /* Passwort vergessen (lib/passwortzuruecksetzen.mjs): jede Anfrage kann eine Mail auslösen — wie die Registrierung
     ein mögliches Werkzeug gegen fremde Postfächer. Je Herkunft 5 je Stunde, steigend; dazu je Adresse (Prüfwert) und
     gesamt (WEITERE). failClosed: Ausfall der Zählerablage → 503, keine Mail. */
  "passwort-vergessen": { versuche: 5, fenster: 3600, sperre: 3600, steigend: true, max: 86400, failClosed: true },
  /* Passwort zurücksetzen (Einlösen): Das Token hat 256 bit, gebremst wird die Rechenzeit (scrypt je Versuch) — wie
     „passwort-setzen", aber failClosed. */
  "passwort-zuruecksetzen": { versuche: 10, fenster: 600, sperre: 600, failClosed: true },
  /* Anmeldung mit E-Mail und Passwort. Strenger als alles andere, weil
     hier zwei Dinge gleichzeitig auf dem Spiel stehen: ein erratbares
     Geheimnis und ein scrypt-Durchlauf je Versuch (rund 32 MB und
     Rechenzeit). Dieselben Zahlen wie beim Anmelden mit Zugangscode, und
     aus demselben Grund steigend: Wer wiederholt anrennt, wartet jedes Mal
     doppelt so lange. */
  "anmelden-konto": { versuche: 8, fenster: 300, sperre: 300, steigend: true,
    max: 7200, failClosed: true },
  /* Sitzung prüfen und abmelden. Kein Geheimnis zu raten — ein Merkmal hat
     256 Bit —, also großzügig wie das Lesen. Gebremst wird, damit ein
     Ansturm nicht die Ablage beschäftigt: Jede Prüfung liest zwei
     Datensätze und schreibt gelegentlich einen. */
  "konto-sitzung": { versuche: 300, fenster: 60, sperre: 60 },
  /* Einen Betrieb anwählen. Kein Geheimnis zu raten — ohne Mitgliedschaft
     gibt es keinen Zugang, und die Absage verrät nicht, ob der Raum
     existiert. Gebremst wird, weil jeder Aufruf eine Arbeitssitzung
     anlegt: Ohne Grenze ließe sich die Sitzungsablage zuschreiben.
     Dreißig je fünf Minuten reichen für jeden Wechsel zwischen
     Arbeitsbereichen und für keinen Ansturm. */
  "betrieb-waehlen": { versuche: 30, fenster: 300, sperre: 300 },
  /* Zweiter Faktor der Verwalterschlüssel (zweifaktor.mjs, WP-32). Sechs
     Stellen sind schnell geraten, wenn niemand bremst: Fünf Versuche je
     fünf Minuten, gezählt je Schlüssel UND je Herkunft, Sperre steigend
     bis zu einem Tag. failClosed: Meldet die Bremse einen Ausfall der
     Ablage, weist /einrichten ab, statt im Prozessspeicher weiterzuzählen. */
  zweifaktor: { versuche: 5, fenster: 300, sperre: 900, steigend: true, max: 86400,
    failClosed: true },
  /* Verlustfall (WR-3, kontowiederherstellung-zugang.mjs): Eröffnen, Rückzug, Freigabe/Ablehnung und Einlösen —
     je Zugang und je Herkunft. Drei Versuche je Stunde, Sperre steigend bis zu einem Tag (Vorschlag aus
     KONTO-WIEDERHERSTELLUNG.md, Abschnitt D; Entscheidung 12). Eröffnen zählt immer (es beendet Sitzungen), die
     übrigen werden nach einem Erfolg entlastet. Der Code aus der App einer Freigabe läuft zusätzlich über
     `zweifaktor` (eigener Zähler `vf:`). failClosed: Ausfall der Zählerablage → 503, nie Durchlass. */
  verlust: { versuche: 3, fenster: 3600, sperre: 3600, steigend: true, max: 86400, failClosed: true },
};

/** Kappung der Zeitstempel im Prozessspeicher, aus GRENZEN abgeleitet (lokalZeitenMax). */
export const LOKAL_ZEITEN_MAX = lokalZeitenMax(GRENZEN);

/* Raum-Bytegrenze für Bestandsabrufe (WP-47b, WP-28 Befund 5). Die Grenze ist eine
   Bytemenge je Minute, geteilt durch die Größe der letzten Antwort; ein üblicher
   Schichtwechsel passt hindurch. Sie wirkt nur als kurze Sperre (15 s) je Raum;
   Aussperren über längere Zeit gibt es nicht. */
export const LESEN_BYTES_JE_MINUTE = 1_200_000_000;
/** Abrufe je Person und Minute für die Obergrenze nach Betriebsgröße (lesenGrenze mit `personen`) und deren Deckel — unter
    LOKAL_ZEITEN_MAX, damit die Zählung im Prozessspeicher die Grenze erreichen kann. */
export const LESEN_JE_PERSON = 3;
export const LESEN_HOECHSTENS = 900;
/** Angenommene Größe, solange die Größe eines Raums nicht bekannt ist: streng. */
export const LESEN_GROESSE_UNBEKANNT = 10_000_000;

/**
 * Wie viele Bestandsabrufe je Minute ein Raum mit dieser Antwortgröße (Bytes)
 * bekommt. Fail closed: unbekannte, leere oder ungültige Größe zählt wie
 * LESEN_GROESSE_UNBEKANNT. Nie unter 1.
 * @param {number} [bytes]
 * @param {number} [personen]  Betriebsgröße, wenn bekannt: hebt nur die Obergrenze der Zahl, nie die Bytegrenze
 * @returns {number}
 */
export function lesenGrenze(bytes, personen) {
  const b = Number.isFinite(bytes) && bytes > 0 ? bytes : LESEN_GROESSE_UNBEKANNT;
  /* Obergrenze der Zahl: die feste, oder — nur mit bekannter Betriebsgröße — LESEN_JE_PERSON Abrufe je Person und Minute
     (Start der App, Quittung eines Stempels, eine Wiederholung), nie über LESEN_HOECHSTENS. Die Bytegrenze gilt immer. */
  const n = Number(personen);
  const deckel = Number.isFinite(n) && n > 0
    ? Math.max(GRENZEN.lesen.versuche, Math.min(LESEN_HOECHSTENS, Math.floor(n) * LESEN_JE_PERSON)) : GRENZEN.lesen.versuche;
  return Math.max(1, Math.min(deckel, Math.floor(LESEN_BYTES_JE_MINUTE / b)));
}

/**
 * Wie viele Bestandsabrufe je Minute EINE Person zur Raumgrenze beitragen darf: die Hälfte von lesenGrenze,
 * abgerundet, nie unter 1 (Art `lesen-raum-anteil`).
 * @param {number} [bytes]
 * @returns {number}
 */
export function lesenAnteilGrenze(bytes) {
  return Math.max(1, Math.floor(lesenGrenze(bytes) / 2));
}

/**
 * Installationsweite Grenze für das Einlösen von Einladungen (ABN-S2-b): Anfragen je Fenster (Sekunden), über alle
 * Herkünfte, nur für /api/einladung/annehmen — getrennt von `anmelden:gesamt`. Vorschlag aus der Bewertung
 * (§8 Nr. 3): 200 je 300 s wie `anmelden-konto`. Betreiber kann anpassen (Betreiberentscheidung; keine
 * Umgebungsvariable, Änderung hier und in pruefungen/abn-a2-s2-sicherheit.test.js).
 */
export const EINLADUNG_ANNEHMEN_GESAMT = Object.freeze({ versuche: 200, fenster: 300 });

/** Grenzen für die weiteren Zähldimensionen — großzügiger als je Herkunft. */
export const WEITERE = {
  /* ABN-S2-b: eigener Gesamtzähler `einladung-annehmen:gesamt`; kein Ziel (das Token nennt vor der Prüfung keinen Raum). */
  "einladung-annehmen": { gesamt: EINLADUNG_ANNEHMEN_GESAMT },
  anmelden: { ziel: { versuche: 40, fenster: 300 }, gesamt: { versuche: 400, fenster: 300 } },
  einrichten: { gesamt: { versuche: 20, fenster: 600 } },
  /* Seit R-A2-1 nur noch Betreiberwege (/api/zugaenge, Zurückziehen durch den Betreiber); Raumlöschungen haben ihren eigenen Zähler `"raum-loeschen"`. */
  zugaenge: { gesamt: { versuche: 40, fenster: 600 } },
  "raum-loeschen": { gesamt: { versuche: 40, fenster: 600 } },
  "zugaenge-lesen": { gesamt: { versuche: 200, fenster: 600 } },
  /* R-A2-1: installationsweite Rategrenze für Nachweise beim Ausstellen einer Einladung — derselbe Wert wie bisher
     (40 je 10 Minuten), aber ein eigener Zähler: Fehlversuche füllen ihn, gelungene Nachweise nehmen ihren Vermerk
     zurück, Aufrufe ohne Nachweis zählen nicht. Restrisiko (Fehlversuche aus ≥ 4 Räumen): Bewertung §3.5. */
  "einladung-nachweis": { gesamt: { versuche: 40, fenster: 600 } },
  /* Auch insgesamt gedeckelt — ein verteilter Ansturm soll nicht durchkommen. */
  starten: { gesamt: { versuche: 60, fenster: 3600 } },
  /* Zwei weitere Dimensionen für die Registrierung: dieselbe Adresse aus
     hundert Herkünften ist ein Angriff auf ein Postfach, und ein verteilter
     Ansturm bleibt je Herkunft unauffällig. Das Ziel ist der Prüfwert der
     Adresse, nie die Adresse selbst. */
  registrierung: { ziel: { versuche: 5, fenster: 3600 },
    gesamt: { versuche: 60, fenster: 3600 } },
  /* E-10: Ein verteilter Ansturm auf das Kontaktformular füllt höchstens 60 Mails je Stunde ins Postfach. Gezählt
     werden nur Anfragen, die wirklich versenden würden (gesamtGrenze, nach Marke, Honigtopf und Eingabeprüfung). */
  kontakt: { gesamt: { versuche: 60, fenster: 3600 } },
  /* Passwort vergessen: dieselbe Adresse aus vielen Herkünften ist ein Angriff auf ein Postfach (3 Mails je Stunde
     und Adresse); die Gesamtgrenze deckelt den verteilten Versuch. */
  "passwort-vergessen": { ziel: { versuche: 3, fenster: 3600 }, gesamt: { versuche: 60, fenster: 3600 } },
  /* Zwei weitere Dimensionen für die Account-Anmeldung. Das Ziel ist der
     Ablageschlüssel der Adresse — ein gepfefferter Prüfwert, nie die
     Adresse selbst: Ein Angriff auf EIN Postfach fällt damit auf, auch
     wenn er aus hundert Herkünften kommt. Die Gesamtgrenze deckelt den
     verteilten Versuch, der je Herkunft unauffällig bleibt. */
  "anmelden-konto": { ziel: { versuche: 20, fenster: 300 },
    gesamt: { versuche: 200, fenster: 300 } },
};

/** Arten, deren Ziel- und Gesamtgrenzen gegen Gleichzeitigkeits-Überschreitungen und Doppeltzählung abgedichtet sind
    (ABN-A2-Folge; schwebende Vermerke in dimensionZaehlen, einschließlich gesamtGrenze). */
export const GLEICHZEITIG_DICHT = Object.freeze(new Set(Object.keys(WEITERE)));

/**
 * Die Kennung, gegen die gezählt wird. Bevorzugt die Sitzung — sonst könnten
 * sich mehrere Personen hinter einem Firmenanschluss gegenseitig ausbremsen.
 * Ohne Sitzung bleibt nur die Adresse.
 */
export function kennung(req, sitzung) {
  if (sitzung && sitzung.bestand) return `s:${kurz(sitzung.bestand)}`;
  return `a:${adressKuerzel(herkunftGruppe(herkunft(req)))}`;
}

/**
 * Die Kennung einer PERSON innerhalb eines Raums (WP-47). Wer stempelt, wird
 * je Person gezählt, nicht je Raum: Ein fehlerhaftes Gerät verbraucht nur sein
 * eigenes Kontingent, und die Kolleginnen im selben Betrieb bleiben frei.
 * Ohne Personenbezug (kein Stempeln möglich) zählt die Rolle der Sitzung.
 * Nur Hashwerte, nie Namen.
 */
export function kennungPerson(sitzung) {
  const s = sitzung || {};
  const wer = s.person !== null && s.person !== undefined ? `p:${s.person}` : `r:${s.rolle || "?"}`;
  return `s:${kurz(s.bestand ?? "")}:${kurz(`${String(s.mandantId ?? s.betrieb ?? "")}|${wer}`)}`;
}

/**
 * Kennung für den Rateschutz von Bestätigungsnachweisen je Person (ABN-A2-Folge).
 * Bei einer Kontositzung gilt das Passwort bzw. der zweite Faktor raumübergreifend, daher wird nach Konto gezählt;
 * bei einer Codesitzung entspricht sie kennungPerson(sitzung). Nur Hashwerte, kein Klartext.
 */
export function kennungNachweisPerson(sitzung) {
  const s = sitzung || {};
  if (s.herkunft && s.herkunft.art === "account" && typeof s.herkunft.accountId === "string" && s.herkunft.accountId)
    return `acc:${kurz(s.herkunft.accountId)}`;
  return kennungPerson(s);
}

/** Die Kennung eines BETRIEBS innerhalb eines Raums (Hashwert): für Zähler, die alle Personen eines Betriebs teilen,
    aber kein anderer Betrieb (R-A2-1, übernommen aus PR #277). */
export function kennungBetrieb(sitzung) {
  const s = sitzung || {};
  return `s:${kurz(s.bestand ?? "")}:b:${kurz(String(s.mandantId ?? s.betrieb ?? ""))}`;
}

/** Die Kennung eines Raums/Betriebs für Lastgrenzen (Hashwert, kein Klartext). */
export const kennungRaum = (raum) => `b:${kurz(raum)}`;

/** Die Kennung eines Zugangscodes für Lastgrenzen (Review-Auflage M1): aus dem
    Ablageschlüssel des Kontos (schon ein Prüfwert), noch einmal gehasht — nie
    der Code selbst. */
export const kennungCode = (kontoSchluessel) => `c:${kurz(kontoSchluessel)}`;

/**
 * Stempel je Minute, die ein Raum insgesamt annimmt — nach Betriebsgröße.
 *
 * Gemessen (docs/acc45/wp28-nachweis.md, Linux-CI, zwei Läufe): Ein Stempel
 * hält die Raumsperre bei 1000 Personen 29–31 ms, bei 2000 Personen 48–124 ms,
 * bei 4000 Personen 82–149 ms. Daraus folgt eine Obergrenze je Raum von
 * 1923–2062/min (≤ 1000), 483–1263/min (≤ 2000) und 403–736/min (4000).
 * Der Deckel ist die HÄLFTE der kleinsten gemessenen Obergrenze der Stufe —
 * die andere Hälfte bleibt für Lesen, Planung und Sicherung, und die
 * Warteschlange vor der Raumsperre (Zeitgrenze 15 s, dann 503) läuft nie auf:
 *   ≤ 1000 Personen   ≈ 960 → 900 je Minute
 *   ≤ 2000 Personen   ≈ 240
 *   darüber           ≈ 200
 * Eine Spitze mit einem Drittel der Belegschaft in fünf Minuten (2000
 * Personen ≈ 133/min) bleibt damit unter dem Deckel.
 *
 * Unbekannte Größe (Prozess frisch gestartet, Raum noch nicht gelesen): die
 * vorsichtige mittlere Stufe, bis der erste Zugriff die Größe liefert.
 * @param {number|null|undefined} personen
 */
export function stempelDeckel(personen) {
  const n = Number(personen);
  if (!Number.isFinite(n) || n <= 0) return 240;
  if (n <= 1000) return 900;
  if (n <= 2000) return 240;
  return 200;
}

/** Die Adresse, von der die Anfrage kommt — roh, nur für Hashwerte.

    Hinter server.mjs steht in `x-forwarded-for` genau EINE Adresse: die,
    die `herkunftBestimmen()` aus Gegenstelle, Kopf und Vertrauensliste
    ermittelt hat (B-XFF-1, WP-32b). Was der Client mitschickte, ist dort
    schon ersetzt. Ruft jemand einen Handler ohne server.mjs auf — die
    Prüfungen tun das —, gilt der erste Eintrag wie bisher. */
export function herkunft(req) {
  const adresse = req.headers.get("x-forwarded-for") || "unbekannt";
  return String(adresse).split(",")[0].trim();
}

/* --------------------------------------------------------------------------
   VERTRAUTE PROXYS (B-XFF-1)

   Bis WP-32b nahm der Server `X-Forwarded-For` von jedem Absender, und
   herkunft() den ERSTEN Eintrag — den, den der Client selbst bestimmt. Wer
   den Dienst am Proxy vorbei erreichte (aus dem Docker-Netz, in Staging),
   bekam mit jedem erfundenen Wert einen frischen Zähler der Bremse.

   Jetzt:
     CENTRIC_VERTRAUTE_PROXYS  Liste von Adressen und Netzen (CIDR), durch
                               Komma oder Leerzeichen getrennt. IPv4 und IPv6.
     leer / nicht gesetzt      niemandem vertrauen: `X-Forwarded-For` wird
                               verworfen, es zählt die Adresse der Gegenstelle.
     Gegenstelle vertraut      die Kette wird von RECHTS gelesen; die erste
                               Adresse, die nicht selbst vertraut ist, ist der
                               Client. Links davon kann der Client schreiben,
                               was er will — es wird nie gelesen.

   Achtung im Betrieb: Ohne Liste sieht der Server hinter Caddy nur noch die
   Adresse des Caddy-Containers — alle Nutzer teilten sich dann EINE Herkunft
   und EINEN Bremszähler. Deshalb meldet der Server das laut
   (xffOhneVertrauen) und /einrichten/umgebung als Warnung.
   -------------------------------------------------------------------------- */

/** IPv4-gemappte IPv6-Adressen (::ffff:10.0.0.1) als IPv4 behandeln. */
export function adresseNormieren(a) {
  let s = String(a || "").trim();
  if (s.startsWith("[") && s.includes("]")) s = s.slice(1, s.indexOf("]"));
  const z = s.indexOf("%");
  if (z > 0) s = s.slice(0, z);
  const m = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(s);
  if (m) return m[1];
  /* IPv4 mit Port (1.2.3.4:5678), wie manche Proxys schreiben. */
  const p = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(s);
  if (p) return p[1];
  return s.toLowerCase();
}

/* --------------------------------------------------------------------------
   HERKUNFT FÜR DIE BREMSE: IPv6 NACH /64 (SI-P7)

   Ein Anschluss bekommt bei IPv6 üblicherweise ein ganzes /64: 2^64 Adressen,
   die ein Gerät frei wechseln darf (Datenschutzadressen tun es von selbst).
   Zählte die Bremse je Adresse, hätte jede Adresse einen frischen Zähler: Die
   Sperre je Herkunft wäre wirkungslos, und der Dienst-Zähler liefe mit
   Fehlversuchen voll (der Dienst bremst dann alle).

   Deshalb zählt die Bremse bei IPv6 je /64 (die ersten vier Glieder). IPv4
   bleibt, wie es war. Adressen, die nur IPv4 einbetten, zählen wie diese
   IPv4-Adresse: IPv4-gemappt (::ffff:a.b.c.d, auch in der Hex-Schreibweise) und
   NAT64 (64:ff9b::/96); sonst teilten sich alle Nutzer eines NAT64-Übergangs
   ein einziges /64 und sperrten einander aus. Was keine Adresse ist
   („unbekannt“), bleibt unverändert.
   -------------------------------------------------------------------------- */

/** Die acht 16-Bit-Glieder einer (normierten) IPv6-Adresse, sonst `null`.
    @param {string} s */
function ipv6Glieder(s) {
  if (isIP(s) !== 6) return null;
  let t = s;
  const m = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(t);   // eingebettete IPv4 am Ende
  if (m) {
    const o = m[2].split(".").map(Number);
    t = `${m[1]}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  let teile;
  if (t.includes("::")) {
    const [links, rechts] = t.split("::");
    const l = links ? links.split(":") : [];
    const r = rechts ? rechts.split(":") : [];
    teile = [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill("0"), ...r];
  } else teile = t.split(":");
  if (teile.length !== 8) return null;
  const glieder = teile.map((h) => parseInt(h, 16));
  return glieder.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? glieder : null;
}

/**
 * Die Adresse, unter der die Bremse zählt: IPv4 wie bisher, IPv6 als /64.
 * @param {string} adresse  roh oder schon normiert
 * @returns {string}
 */
export function herkunftGruppe(adresse) {
  const a = adresseNormieren(adresse);
  const g = ipv6Glieder(a);
  if (!g) return a;
  const v4 = (hoch, tief) => `${hoch >> 8}.${hoch & 255}.${tief >> 8}.${tief & 255}`;
  /* IPv4-gemappt (::ffff:0:0/96) und NAT64 (64:ff9b::/96): zählt wie die eingebettete IPv4-Adresse. */
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return v4(g[6], g[7]);
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return v4(g[6], g[7]);
  return `${g.slice(0, 4).map((x) => x.toString(16)).join(":")}::/64`;
}

/**
 * Die Vertrauensliste als BlockList. Ungültige Einträge werfen — eine
 * vertippte Liste soll den Start anhalten, nicht still niemandem oder allen
 * vertrauen.
 * @param {string} [text]
 */
export function vertrauteListe(text) {
  const liste = new BlockList();
  let anzahl = 0;
  for (const roh of String(text || "").split(/[\s,]+/).filter(Boolean)) {
    const [adr, bits] = roh.split("/");
    const a = adresseNormieren(adr);
    const art = isIP(a);
    if (!art) throw new Error(`CENTRIC_VERTRAUTE_PROXYS: „${roh}" ist keine Adresse.`);
    const typ = art === 4 ? "ipv4" : "ipv6";
    if (bits === undefined) liste.addAddress(a, typ);
    else {
      const n = Number(bits);
      if (!Number.isInteger(n) || n < 0 || n > (art === 4 ? 32 : 128))
        throw new Error(`CENTRIC_VERTRAUTE_PROXYS: „${roh}" hat keine gültige Präfixlänge.`);
      liste.addSubnet(a, n, typ);
    }
    anzahl++;
  }
  return { liste, anzahl };
}

/** @param {{liste: BlockList, anzahl: number}} v */
function vertraut(v, adresse) {
  if (!v || !v.anzahl) return false;
  const a = adresseNormieren(adresse);
  const art = isIP(a);
  if (!art) return false;
  return v.liste.check(a, art === 4 ? "ipv4" : "ipv6");
}

/**
 * Stammt die unmittelbare Gegenstelle aus der Vertrauensliste (CENTRIC_VERTRAUTE_PROXYS)?
 * @param {string|undefined} gegenstelle  req.socket.remoteAddress
 * @param {{liste: BlockList, anzahl: number}} v  aus vertrauteListe()
 * @returns {boolean}
 */
export function istVertrauterProxy(gegenstelle, v) {
  return vertraut(v, gegenstelle);
}

/**
 * Wer ist der Client? Reine Funktion — server.mjs ruft sie für jede Anfrage.
 *
 * @param {string|undefined} gegenstelle  req.socket.remoteAddress
 * @param {string|null|undefined} xff     mitgeschickter Kopf (Komma-Liste)
 * @param {{liste: BlockList, anzahl: number}} v  aus vertrauteListe()
 * @returns {string}
 */
export function herkunftBestimmen(gegenstelle, xff, v) {
  const direkt = adresseNormieren(gegenstelle) || "unbekannt";
  if (!xff || !vertraut(v, direkt)) return direkt;
  const kette = String(xff).split(",").map((x) => adresseNormieren(x)).filter(Boolean);
  for (let i = kette.length - 1; i >= 0; i--) {
    if (!isIP(kette[i])) return direkt;   // Unsinn in der Kette: nicht weiterlesen
    if (!vertraut(v, kette[i])) return kette[i];
  }
  /* Alle Einträge vertraut (Proxy hinter Proxy im selben Netz): der äußerste. */
  return kette[0] || direkt;
}

let xffOhneListe = 0;
/** Zählt Anfragen mit X-Forwarded-For bei leerer Vertrauensliste und meldet die erste laut. */
export function xffOhneVertrauenMelden() {
  xffOhneListe++;
  if (xffOhneListe === 1)
    console.warn("WARNUNG: Anfrage mit X-Forwarded-For, aber CENTRIC_VERTRAUTE_PROXYS ist leer. "
      + "Der Kopf wird ignoriert; alle Anfragen zählen unter der Adresse der Gegenstelle. "
      + "Hinter Caddy heißt das: EINE Herkunft für alle Nutzer — die Bremse träfe alle gemeinsam. "
      + "Das Netz des Caddy-Containers in CENTRIC_VERTRAUTE_PROXYS eintragen (docs/CADDY-UND-XFF.md).");
}
/** Wie oft kam X-Forwarded-For ohne Vertrauensliste an? Für /einrichten/umgebung. */
export const xffOhneVertrauen = () => xffOhneListe;

/* --------------------------------------------------------------------------
   HERKUNFT EINER SCHREIBENDEN ANFRAGE

   Die Anwendung führt ihr Sitzungsmerkmal im Kopf `authorization`, nicht in
   einem Cookie. Ein fremdes Blatt kann damit keine Anfrage in fremdem Namen
   auslösen — der Browser schickt den Kopf nicht mit, und ohne ihn ist die
   Anfrage nicht angemeldet. Klassischer CSRF ist hier also bereits durch die
   Bauweise ausgeschlossen.

   Trotzdem eine zweite Linie: Kommt eine zustandsändernde Anfrage mit einem
   `Origin`, der nicht zu dieser Seite gehört, wird sie abgewiesen. Das kostet
   nichts und fängt den Fall ab, in dem eines Tages doch ein Cookie oder ein
   Merkmal im Speicher des Browsers dazukommt.

   Fehlt der Kopf ganz, wird durchgelassen: So rufen Skripte, Sicherungsläufe
   und Prüfungen an, und die sollen weiter arbeiten können.
   -------------------------------------------------------------------------- */
export function herkunftErlaubt(req) {
  const methode = (req.method || "GET").toUpperCase();
  if (methode === "GET" || methode === "HEAD" || methode === "OPTIONS") return true;
  const roh = req.headers.get("origin");
  if (roh === null || roh === undefined) return true;          // kein Browserblatt (Skripte, Sicherungsläufe)
  /* W38: Ein vorhandener, aber leerer oder literaler „null“-Origin (sandboxed iframe, data:/file:, Redirect-Kette) ist
     kein fehlender Kopf, sondern eine undurchsichtige Browserherkunft — zustandsändernd abweisen. */
  if (!String(roh).trim() || String(roh).trim() === "null") return false;
  let fremd, fremdScheme;
  try { const u = new URL(roh); fremd = u.host; fremdScheme = u.protocol; } catch { return false; }
  if (!fremd || (fremdScheme !== "http:" && fremdScheme !== "https:")) return false;
  let eigenScheme = null;
  const eigen = new Set();
  try { const u = new URL(req.url); if (u.host) { eigen.add(u.host); eigenScheme = u.protocol; } } catch { /* ohne */ }
  /* Kein ungeprüfter x-forwarded-host: server.mjs übernimmt diesen Kopf
     nur von vertrauten Proxys (CENTRIC_VERTRAUTE_PROXYS) in req.url und
     entfernt ihn sonst. */
  const host = req.headers.get("host");
  if (host) { const h = String(host).split(",")[0].trim(); if (h) eigen.add(h); }
  if (!eigen.has(fremd)) return false;
  /* Scheme-Downgrade: Kommt die Anfrage als https an, darf der Origin nicht http sein. Umgekehrt (Origin https, req.url http)
     bleibt erlaubt: so sieht es hinter einem TLS-terminierenden Proxy aus. */
  if (eigenScheme === "https:" && fremdScheme === "http:") return false;
  return true;
}

/* --------------------------------------------------------------------------
   HERKUNFT EINER COOKIE-GESTÜTZTEN ANFRAGE

   `herkunftErlaubt` lässt eine Anfrage ohne `Origin` durch. Das ist richtig,
   solange das Sitzungsmerkmal im Kopf `authorization` steht: Ein fremdes
   Blatt kann diesen Kopf nicht setzen, also ist eine Anfrage ohne Origin
   entweder ein Skript (das seinen eigenen Schlüssel mitbringt) oder nicht
   angemeldet.

   Für ein Cookie gilt das NICHT. Ein Cookie schickt der Browser von selbst,
   auch wenn ein fremdes Blatt die Anfrage auslöst. Genau der Fall, den
   `herkunftErlaubt` durchlässt — zustandsändernd, ohne Origin — wäre dann
   die Lücke. Deshalb eine eigene, strengere Prüfung für die Endpunkte, die
   mit dem Account-Cookie arbeiten. Die bestehende bleibt unberührt: Sie
   gehört zu einem anderen Verfahren.

   Die Regeln, und warum:

     Fetch-Metadata zuerst. `sec-fetch-site` setzt der Browser selbst, ein
     Blatt kann es nicht fälschen. Steht dort `cross-site` oder
     `same-site` (ein Nachbar-Host derselben Registry-Domain), ist Schluss —
     für JEDE Methode, auch für das Lesen.

     Lesend (GET, HEAD) ist danach frei. Eine fremde Seite kann eine solche
     Antwort nicht lesen: Es gibt keinen CORS-Kopf, und JSON ohne
     `Access-Control-Allow-Origin` bleibt für sie unzugänglich.

     Zustandsändernd ist ausschließlich POST, und dafür MUSS ein `Origin`
     kommen, der zu diesem Wirt gehört. Fehlt er ganz, gilt die Anfrage nur
     dann als eigen, wenn der Browser `sec-fetch-site: same-origin`
     mitschickt. Ein Aufruf ohne beides — typisch für curl — wird
     abgewiesen. Das ist Absicht und der Unterschied zur alten Prüfung:
     Hier gibt es keinen Aufrufer, der ein Recht darauf hätte.

   Damit ist auch Login-CSRF gedeckt: Niemand kann einen fremden Browser in
   ein Konto anmelden, das er kontrolliert, denn der Anmeldeaufruf braucht
   einen eigenen Origin. Und Logout-CSRF ebenso — ein fremdes Blatt kann
   niemanden abmelden. Ein zusätzliches CSRF-Token würde daran nichts
   verbessern: Es wäre ein zweites Geheimnis auf demselben Weg, auf dem
   schon der Origin verlangt wird. Sollte die Origin-Pflicht eines Tages
   fallen — etwa für einen Aufrufer ohne Browser —, braucht es das Token;
   solange sie steht, nicht.
   -------------------------------------------------------------------------- */

/* --------------------------------------------------------------------------
   DER VERTRAUENSANKER

   Der erste Entwurf dieser Prüfung nahm die eigene Adresse aus der Anfrage:
   `host`, `x-forwarded-host`, die Adresse des Request-Objekts. Das war
   falsch, und zwar nachweisbar — mit

     Host: intern:3000
     X-Forwarded-Host: boese.example
     Origin: https://boese.example

   galt eine fremde Herkunft als eigen. Ob ein Angreifer diese Köpfe bis
   hierher bringt, hängt am Reverse Proxy; dessen Konfiguration liegt NICHT in
   diesem Repository und ist damit nicht nachweisbar. Eine Sicherheitsprüfung
   darf sich nicht auf eine Annahme stützen, die sich nicht prüfen lässt.

   Deshalb entscheidet die eigene, ausdrücklich konfigurierte Adresse —
   dieselbe, die auch in jeder Mail steht (CENTRIC_BASIS, siehe
   anwendungsAdresse() in post.mjs; die Vorgabe ist die Produktionsadresse).
   Sie kommt aus der Umgebung des Containers, nicht aus der Anfrage, und
   lässt sich von außen nicht setzen.

   Örtliche Adressen bleiben zusätzlich erlaubt — localhost, 127.0.0.1,
   [::1] —, und nur dann, wenn die Anfrage selbst örtlich adressiert ist und
   der ganze Ursprung übereinstimmt. Das ist der Entwicklungs- und Prüffall.
   In einer Auslieferung kommt keine Anfrage mit einem örtlichen Host an:
   Caddy spricht den Container unter seinem Dienstnamen an, und der ist nicht
   „localhost".

   Wer die Anwendung unter einer zweiten Adresse betreibt, setzt
   CENTRIC_BASIS — nicht einen Kopf. Dasselbe gilt für einen
   Entwicklungsserver mit eigenem Port: Er braucht CENTRIC_BASIS, sonst ist
   sein Ursprung ein fremder.
   -------------------------------------------------------------------------- */

/** Die eigene Adresse als Ursprung: Schema und Wirt, ohne Pfad. Kommt aus
    der Umgebung, nie aus der Anfrage. */
function ankerUrsprung() {
  const roh = (process.env.CENTRIC_BASIS || "https://app.centric-dienstplanung.de")
    .trim().replace(/\/+$/, "");
  try { return new URL(roh).origin; } catch { return null; }
}

/** Ist das ein örtlicher Name? Nur diese vier Schreibweisen — kein Muster,
    das sich mit einer erfundenen Domain wie „localhost.boese.example"
    austricksen lässt. */
const OERTLICH = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const oertlich = (name) => OERTLICH.has(String(name || "").toLowerCase());

/**
 * Gehört dieser Ursprung zu dieser Anwendung?
 * @param {string} roh   der Wert des Kopfes `origin`
 * @param {Request} req
 */
function ursprungEigen(roh, req) {
  let u;
  /* Zwei `Origin`-Köpfe kommen als „a, b" an — daran scheitert das Zerlegen,
     und das ist richtig: Widersprüchliche Angaben sind keine Herkunft. */
  try { u = new URL(roh); } catch { return false; }
  const anker = ankerUrsprung();
  if (anker && u.origin === anker) return true;
  if (!oertlich(u.hostname)) return false;
  /* Örtlich: Die Anfrage muss selbst örtlich adressiert sein, und dann muss
     der ganze Ursprung passen — Schema, Wirt und Port. Nur den Wirt zu
     vergleichen wäre eine Einladung: „https://127.0.0.1:3000" gälte dann als
     eigen, obwohl die Anfrage über http kam. */
  let eigen;
  try { eigen = new URL(req.url); } catch { return false; }
  return oertlich(eigen.hostname) && u.origin === eigen.origin;
}

/**
 * Darf diese Anfrage mit dem Account-Cookie arbeiten?
 * @param {Request} req
 * @returns {boolean}
 */
export function herkunftStreng(req) {
  const methode = (req.method || "GET").toUpperCase();

  const ziel = req.headers.get("sec-fetch-site");
  if (ziel && ziel !== "same-origin" && ziel !== "none") return false;

  if (methode === "GET" || methode === "HEAD") return true;
  if (methode !== "POST") return false;

  const roh = req.headers.get("origin");
  if (!roh || roh === "null") return ziel === "same-origin";
  return ursprungEigen(roh, req);
}

/**
 * Prüft und zählt in einem Zug. Gibt zurück, ob weitergemacht werden darf.
 *
 * Ein Zähler je Kennung und Fenster, gleitend gelesen: das vorige Fenster
 * zählt anteilig mit (siehe GLEITENDES FENSTER). Kein Tokenbucket — für
 * einen Dienst dieser Größe wäre das Aufwand ohne Gewinn.
 *
 * Fail-closed: Ein Fehler der Ablage öffnet die Bremse nicht. Gezählt wird
 * dann im Prozessspeicher weiter (degradiert — je Prozess statt je Dienst),
 * und ein unlesbarer Sperreintrag gilt als Sperre. `fehler` im Ergebnis
 * meldet den Ausfall an den Aufrufer.
 *
 * `optionen.nurHerkunft` (ABN-S2-a): nur die Herkunft zählen und prüfen — Ziel- und Gesamtgrenze (WEITERE) werden
 * weder geprüft noch vermerkt. Für einen bereits als GÜLTIG erkannten Betreibercode (daten.mjs, anmelden) und für das
 * Kontaktformular (E-10, Review W13 M-1: dessen Gesamtgrenze zählt erst nach der Prüfung, siehe gesamtGrenze);
 * Sperre, Stufe und Zähler der Herkunft gelten unverändert.
 */
const eigenSchluessel = (obj, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(obj, k);

/**
 * Nur die Gesamtgrenze einer Art (WEITERE[art].gesamt) prüfen und, wenn frei, einen Versuch vermerken — ohne
 * Herkunft, Sperre oder Stufe. Für Wege, deren Gesamtgrenze erst NACH der eigenen Prüfung zählen soll (E-10
 * Kontaktformular, Review W13 M-1: sonst sperren Müllanfragen das Formular für alle). Der Aufrufer bremst die
 * Herkunft vorher mit bremse(art, …, { nurHerkunft: true }). Fehler der Ablage: bei failClosed gesperrt.
 * @returns {Promise<{frei: boolean, wartet?: number, grund?: string, dimension?: string, fehler?: string}>}
 */
export async function gesamtGrenze(art) {
  const w = eigenSchluessel(WEITERE, art) ? WEITERE[art]?.gesamt : null;
  if (!w) return { frei: true };
  const jetztMs = Date.now();
  const gl = fensterLage(jetztMs, w.fenster);
  const gb = `${art}:gesamt`;
  try {
    const s = takt();
    const d = await dimensionZaehlen(s, gb, gl.index, w.fenster, w.versuche, jetztMs);
    if (!d.frei)
      return { frei: false, wartet: d.wartet, grund: "ungewöhnlich hohes Aufkommen", dimension: "gesamt" };
    return { frei: true };
  } catch (e) {
    const fehler = String((e && /** @type {any} */ (e).message) || e).slice(0, 120);
    const basisG = eigenSchluessel(GRENZEN, art) ? GRENZEN[art] : GRENZEN.lesen;
    if (!basisG?.failClosed) return { frei: true, fehler };
    ausfallMelden(art, fehler);
    return { frei: false, wartet: w.fenster, grund: "ausfall", dimension: "gesamt", fehler };
  }
}

export async function bremse(art, kennung, ziel, optionen = {}) {
  const bekannt = eigenSchluessel(GRENZEN, art);
  /* W19-P2-01: kein stummer Fail-Open-Durchfall bei unbekannter Bremsart — sicherer Rückfall auf „lesen“. */
  const basisG = bekannt ? GRENZEN[art] : GRENZEN.lesen;
  const artSchluessel = bekannt ? art : `unbekannt:${String(art || "leer").slice(0, 40)}`;
  /* Eigene Grenze dieses Aufrufs (WP-47b: Lesebremse nach Bestandsgröße).
     Alles andere — Fenster, Sperre, failClosed — bleibt die der Art. */
  /* Erst abrunden, dann mindestens 1: eine Grenze von 0 würde jeden Aufruf sperren,
     0,5 darf nicht zu 0 werden. Eine angegebene, aber nicht endliche Grenze zählt
     wie der Vorgabewert. */
  const g = Number.isFinite(optionen?.versuche)
    ? { ...basisG, versuche: Math.max(1, Math.floor(optionen.versuche)) }
    : basisG;
  /** Die Vermerke, die dieser Aufruf für Ziel und Gesamt angelegt hat — nach
      einer gelungenen Anmeldung werden genau sie zurückgenommen (anmeldungGelungen). */
  const zurueck = [];
  const s = takt();
  const jetztMs = Date.now();
  const jetzt = Math.floor(jetztMs / 1000);
  const lage = fensterLage(jetztMs, g.fenster);
  const fenster = lage.index;
  const basis = `${artSchluessel}:${kennung}`;
  const schluessel = `${basis}:${fenster}`;
  const vorigSchluessel = `${basis}:${fenster - 1}`;
  const sperreSchluessel = `sperre:${artSchluessel}:${kennung}`;

  /* Der Speicherzähler zählt genau einmal je Aufruf — im Normalweg wie im
     Ausfall, egal an welcher Stelle die Ablage wirft. */
  let lokalStand = null;
  /** W190 (Opus): der Zeitstempel, den DIESER Aufruf beim Zählen setzt — für eigeneVermerkeZuruecknehmen. */
  let eigeneZeit = null;
  /** Vorläufige prozesslokale Sperre dieses Aufrufs (nur bis setJSON(sperreSchluessel) gelingt). */
  let vorlaeufigeSperre = null;
  let eigenerVermerk = null;
  const lokalGezaehlt = () => {
    if (lokalStand === null) {
      eigeneZeit = lokalZaehlen(schluessel, lage.ende + g.fenster * 1000);
      lokalStand = imFenster([...lokalZeiten(vorigSchluessel), ...lokalZeiten(schluessel)], jetztMs, g.fenster, g.versuche).n;
    }
    return lokalStand;
  };

  try {
    /* Steht eine Sperre? Die überdauert das Zählfenster. */
    let gesperrt;
    try {
      gesperrt = await s.get(sperreSchluessel, { type: "json" });
    } catch (e) {
      /* Plattenfehler (EIO, EACCES …): Ob hier eine Langzeitsperre steht,
         ist unbekannt — im Speicher ist sie nach einem Neustart nicht mehr.
         Bei sicherheitskritischen Arten (failClosed) gilt die Kennung
         deshalb als gesperrt; überschrieben wird nichts, eine lesbare
         Sperre käme sonst kürzer zurück, als sie war. Alle anderen Arten
         zählen unten im Speicher weiter (degradiert, mit `fehler`). */
      if (e && /** @type {any} */ (e).code) {
        if (!g.failClosed) throw e;
        const fehler = String(/** @type {any} */ (e).message || e).slice(0, 120);
        ausfallMelden(artSchluessel, fehler);
        return { frei: false, wartet: g.sperre, grund: "gesperrt", fehler };
      }
      gesperrt = undefined;
    }
    if (gesperrt === undefined || (gesperrt !== null
        && (typeof gesperrt !== "object" || !Number.isFinite(gesperrt.bis)))) {
      /* Der Eintrag ist da, aber unlesbar. Er war eine Sperre — also gilt er
         als Sperre. Er wird durch eine frische ersetzt, damit er wie jede
         andere abläuft, statt die Kennung für immer auszusperren. */
      await s.setJSON(sperreSchluessel, { bis: jetzt + g.sperre, seit: jetzt, stufe: 0,
        ersetzt: "unlesbar" }).catch(() => {});
      return { frei: false, wartet: g.sperre, grund: "gesperrt" };
    }
    if (gesperrt && gesperrt.bis > jetzt)
      return { frei: false, wartet: gesperrt.bis - jetzt, grund: "gesperrt" };
    const lsNachLesen = lokalSperreLesen(basis, jetzt);
    if (lsNachLesen)
      return { frei: false, wartet: lsNachLesen.bis - jetzt, grund: "gesperrt" };

    /* Weitere Dimensionen: Ziel und Gesamtaufkommen. Sie sperren nicht
       dauerhaft, sondern bremsen nur für dieses Fenster — sonst könnte
       jemand einen fremden Betrieb absichtlich lahmlegen, indem er dessen
       Zugang mit Fehlversuchen bombardiert. */
    const w = optionen?.nurHerkunft === true || !bekannt ? null : WEITERE[art];
    if (w) {
      if (w.ziel && ziel) {
        const zl = fensterLage(jetztMs, w.ziel.fenster);
        const zb = `${art}:ziel:${ziel}`;
        const dz = await dimensionZaehlen(s, zb, zl.index, w.ziel.fenster, w.ziel.versuche, jetztMs);
        if (!dz.frei)
          return { frei: false, wartet: dz.wartet,
            grund: "ungewöhnlich viele Versuche für diesen Betrieb", dimension: "ziel" };
        zurueck.push(dz.schluessel);
      }
      if (w.gesamt) {
        const gl = fensterLage(jetztMs, w.gesamt.fenster);
        const gb = `${art}:gesamt`;
        const dg = await dimensionZaehlen(s, gb, gl.index, w.gesamt.fenster, w.gesamt.versuche, jetztMs);
        if (!dg.frei) {
          for (const zk of zurueck) await s.delete(zk).catch(() => {});
          return { frei: false, wartet: dg.wartet,
            grund: "ungewöhnlich hohes Aufkommen", dimension: "gesamt" };
        }
        zurueck.push(dg.schluessel);
      }
    }
    const lsVorZaehlen = lokalSperreLesen(basis, jetzt);
    if (lsVorZaehlen)
      return { frei: false, wartet: lsVorZaehlen.bis - jetzt, grund: "gesperrt", vermerke: zurueck };

    /* Ein Schlüssel je Versuch statt eines Zählers.

       Vorher wurde gelesen, geprüft und zurückgeschrieben — drei Schritte
       ohne Atomarität. Hundert gleichzeitige Anfragen lasen alle n = 0,
       kamen alle durch und schrieben alle n = 1. Die Bremse griff gegen
       sequenzielles Vertippen und war gegen einen parallelen Angriff
       wirkungslos, auch beim Verwaltungskennwort.

       Die Ablage kennt kein atomares Hochzählen. Ein eigener Schlüssel
       je Versuch braucht keins: Jeder Schreibvorgang ist unabhängig, und
       gezählt wird durch Auflisten. Zwei parallele Anfragen erzeugen zwei
       Einträge — nicht einen. */
    /* Erst vermerken, dann zählen — nicht umgekehrt.

       Zählt man zuerst, sehen alle gleichzeitig eintreffenden Anfragen
       denselben Stand und kommen alle durch; gemessen kamen so 55 von 60
       parallelen Versuchen bis zur Prüfung. Vermerkt jede Anfrage zuerst
       ihren eigenen Versuch, sieht sie beim Zählen mindestens sich selbst
       und alles, was bereits gelandet ist. Der Schlupf schrumpft damit auf
       die Schreiblaufzeit statt auf die gesamte Anfragedauer.

       Restlücke: Ein wirklich gleichzeitiger Schwarm kann sich noch
       gegenseitig übersehen. Wer das dicht haben will, hinterlegt einen
       atomaren Zähler — siehe atomarZaehlen() unten. */
    /* Zuerst im Speicher zählen: Wirft die Ablage gleich danach, ist dieser
       Versuch trotzdem gezählt. */
    const hatAtomar = !!(process.env.REDIS_REST_URL && process.env.REDIS_REST_TOKEN);
    const lokalN = lokalGezaehlt();
    /* Drei Quellen, absteigend nach Verlässlichkeit. Genommen wird der
       höchste Wert: Wer auf irgendeinem Weg über der Grenze liegt, ist
       über der Grenze. Alle drei gleitend gelesen.
       Bei lokal überschrittener Grenze (ohne atomaren Fremddienst) wird kein
       überflüssiger Vermerk mehr geschrieben — so treiben parallele Absagen
       den Blobzähler der ersten `versuche` Anfragen nicht vorzeitig hoch. */
    let atomar = null;
    let blobN = 0;
    if (hatAtomar || lokalN <= g.versuche) {
      eigenerVermerk = await versuchVermerken(s, schluessel);
      atomar = await atomarZaehlen(schluessel, vorigSchluessel, g.fenster);
      if (atomar === null) {
        blobN = imFenster(await versucheZaehlen(s, basis, fenster), jetztMs, g.fenster, g.versuche).n;
      }
    }
    const atomarN = atomar ? gewichtet(atomar.laufend, atomar.vorig, lage.anteil) : 0;
    const stand = { n: Math.max(lokalN, atomarN, blobN) };
    if (stand.n > g.versuche) {
      const schonGesperrt = lokalSperreLesen(basis, jetzt);
      if (schonGesperrt)
        return { frei: false, wartet: schonGesperrt.bis - jetzt, grund: "gesperrt",
          stufe: schonGesperrt.stufe, vermerke: zurueck };
      /* Synchron sperren, bevor das nächste await läuft: verhindert mehrfaches Hochstufen und Durchschlupf. */
      vorlaeufigeSperre = { bis: jetzt + g.sperre, stufe: 0 };
      lokalSperreSetzen(basis, vorlaeufigeSperre);
      /* Steigende Sperre: Wer wiederholt anrennt, wartet jedes Mal doppelt
         so lange. Für einen ehrlichen Nutzer, der sich einmal vertippt,
         ändert sich nichts — für einen Angreifer wird jeder weitere Anlauf
         teurer als der vorige. */
      const bisher = await s.get(`stufe:${artSchluessel}:${kennung}`, { type: "json" });
      const bisherObj = bisher && typeof bisher === "object" && !Array.isArray(bisher) ? bisher : { n: 0 };
      const bisherN = typeof bisherObj.n === "number" && Number.isFinite(bisherObj.n) && bisherObj.n >= 0
        ? Math.min(12, Math.floor(bisherObj.n)) : 0;
      /* Die Stufe verfällt (SI-P7): Eine Stufe je `stufeVerfall` Sekunden seit dem ENDE der letzten Sperre. Ohne das stiege
         sie hinter einem Stations-NAT mit gelegentlichen Tippfehlern über Tage auf die längste Sperre, weil gelungene
         Anmeldungen sie nicht mehr zurücksetzen. Ein Angreifer, der ohne Pause weiter anrennt, steigt weiter bis `max`.
         Gemessen wird ab dem Ende (`ende`), nicht ab dem Setzen (`zuletzt`, Review SI-P7): Sonst verfiel eine Sperre von
         4800 s schon während sie lief um eine Stufe, und die Höchstdauer wurde nie erreicht. Alte Einträge ohne `ende`
         rechnen wie bisher ab `zuletzt`. */
      const seitEnde = bisherObj.ende ?? bisherObj.zuletzt;
      const abgebaut = g.stufeVerfall && typeof seitEnde === "number" && Number.isFinite(seitEnde) && seitEnde > 0
        ? Math.max(0, Math.floor((jetzt - seitEnde) / g.stufeVerfall)) : 0;
      const stufe = g.steigend ? Math.max(0, bisherN - abgebaut) : 0;
      const dauer = g.steigend
        ? Math.min(g.max || 86400, g.sperre * Math.pow(2, stufe))
        : g.sperre;
      lokalSperreSetzen(basis, { bis: jetzt + dauer, stufe });
      await s.setJSON(sperreSchluessel, { bis: jetzt + dauer, seit: jetzt, stufe });
      vorlaeufigeSperre = null;
      if (g.steigend) await s.setJSON(`stufe:${artSchluessel}:${kennung}`,
        { n: Math.min(stufe + 1, 12), zuletzt: jetzt, ende: jetzt + dauer });
      /* Die Strafe tragen Sperre und Stufe. Der Zählstand wird geleert —
         sonst zählte das vorige Fenster nach Ablauf der Sperre gleitend
         weiter, und wer Retry-After befolgt, wäre mit dem ersten Versuch
         wieder gesperrt, doppelt so lange. Erst NACH dem Schreiben der
         Sperre: Scheitert es, bleibt der Speicherzähler die einzige
         Erinnerung (catch unten). */
      await zaehlerLeeren(s, artSchluessel, kennung, fenster);
      /* `vermerke`: die Ziel-/Gesamtvermerke dieses abgewiesenen Aufrufs (R-A2-1R, Review #536). Bewusst NICHT
         `zurueck` — bestehende Aufrufer (vermerkeZuruecknehmen/entlasten mit einem gesperrten Ergebnis) bleiben
         unverändert; nur wer ausdrücklich will, nimmt sie zurück (einladung.mjs). */
      return { frei: false, wartet: dauer, grund: "zu viele Versuche", stufe, vermerke: zurueck };
    }
    /* Gelegentlich aufräumen, damit die Vermerke nicht mitwachsen. */
    if (Math.random() < 0.02) alteFensterRaeumen(s, artSchluessel, fenster).catch(() => {});
    /* W190 (F5): `eigen` — genau die Vermerke DIESES Aufrufs je Herkunft (Ablage und Prozessspeicher), für
       eigeneVermerkeZuruecknehmen. Nie die anderer Aufrufe. */
    return { frei: true, uebrig: Math.max(0, Math.floor(g.versuche - stand.n)), zurueck,
      eigen: { herkunft: eigenerVermerk, lokal: schluessel, zeit: eigeneZeit } };
  } catch (e) {
    const basisGekappt = schluesselKappen(basis);
    if (vorlaeufigeSperre && lokalGesperrt.get(basisGekappt) === vorlaeufigeSperre) lokalGesperrt.delete(basisGekappt);
    /* Fällt die Ablage aus, wird NICHT durchgelassen, sondern im
       Prozessspeicher weitergezählt. Vorher hieß es hier „Verfügbarkeit vor
       Schutz“ und `{frei: true}` — damit öffnete schon ein beschädigter
       Sperreintrag die Bremse dauerhaft, und eine Sperre, die sich nicht
       schreiben ließ, ließ ausgerechnet den Versuch über der Grenze durch.
       Degradiert heißt: Die Grenze gilt je Prozess, Ziel und Gesamtaufkommen
       fallen weg (dafür gibt es die Notbremse). Der Betrieb läuft weiter,
       solange niemand die Grenze reißt. */
    const fehler = String(e && /** @type {any} */ (e).message || e).slice(0, 120);
    ausfallMelden(artSchluessel, fehler);
    const n = lokalGezaehlt();
    const eigen = { herkunft: eigenerVermerk, lokal: schluessel, zeit: eigeneZeit };
    const extra = { ...(zurueck.length ? { zurueck } : {}), eigen };
    if (n > g.versuche)
      return { frei: false, wartet: g.sperre, grund: "zu viele Versuche", fehler, ...extra };
    return { frei: true, uebrig: Math.max(0, Math.floor(g.versuche - n)), fehler, ...extra };
  }
}

/**
 * Lesender Blick auf die Bremse (Stapeleinladung): Wie viel Platz ist in der Grenze dieser Art und Kennung noch, ohne
 * einen Versuch zu vermerken? Zählt dieselben Quellen wie bremse() (Prozessspeicher, Ablage), schreibt aber nichts und
 * löst nie eine Sperre aus. Wer einen Versuch erst dann macht, wenn dieser Blick Platz zeigt (und `reserve` Plätze für
 * andere Aufrufer lässt), stößt nicht an die Grenze. Die Grenze selbst bleibt unverändert; GRENZEN wird nicht gelesen,
 * um sie zu ändern. Ein atomarer Fremdzähler (Upstash-Zähler, siehe oben) wird nicht gelesen (INCR zählt immer mit): dort zählt der
 * Aufrufer zusätzlich selbst. Lässt sich die Ablage nicht lesen: nicht frei (fail-closed).
 * @param {string} art @param {string} kennung
 * @param {{ reserve?: number }} [optionen]  `reserve`: so viele Versuche der Grenze bleiben für andere Aufrufer frei
 * @returns {Promise<{ frei: boolean, wartet: number, n: number, grenze: number, fenster: number, uebrig: number, grund?: string }>}
 */
export async function bremseVorschau(art, kennung, optionen = {}) {
  const bekannt = eigenSchluessel(GRENZEN, art);
  const g = bekannt ? GRENZEN[art] : GRENZEN.lesen;
  const artSchluessel = bekannt ? art : `unbekannt:${String(art || "leer").slice(0, 40)}`;
  const reserve = Math.max(0, Math.floor(Number(optionen.reserve) || 0));
  const jetztMs = Date.now();
  const jetzt = Math.floor(jetztMs / 1000);
  const lage = fensterLage(jetztMs, g.fenster);
  const basis = `${artSchluessel}:${kennung}`;
  const zu = (grund, wartet) => ({ frei: false, wartet, n: g.versuche, grenze: g.versuche, fenster: g.fenster, uebrig: 0, grund });
  try {
    const s = takt();
    const gesperrt = await s.get(`sperre:${artSchluessel}:${kennung}`, { type: "json" });
    if (gesperrt === undefined || (gesperrt !== null && (typeof gesperrt !== "object" || !Number.isFinite(gesperrt.bis))))
      return zu("gesperrt", g.sperre);
    if (gesperrt && gesperrt.bis > jetzt) return zu("gesperrt", gesperrt.bis - jetzt);
    const lsV = lokalSperreLesen(basis, jetzt);
    if (lsV) return zu("gesperrt", lsV.bis - jetzt);
    const lokalListe = [...lokalZeiten(`${basis}:${lage.index - 1}`), ...lokalZeiten(`${basis}:${lage.index}`)];
    const blobListe = await versucheZaehlen(s, basis, lage.index);
    const nLokal = imFenster(lokalListe, jetztMs, g.fenster, g.versuche).n;
    const nBlob = imFenster(blobListe, jetztMs, g.fenster, g.versuche).n;
    const n = Math.max(nLokal, nBlob);
    /* Der nächste Versuch wäre der (n + 1)-te; frei, solange danach noch `reserve` Plätze bleiben. */
    const erlaubt = g.versuche - reserve;
    if (n + 1 <= erlaubt) return { frei: true, wartet: 0, n, grenze: g.versuche, fenster: g.fenster, uebrig: erlaubt - n };
    /* Bis genug Versuche aus dem Fenster gefallen sind, dass ein weiterer Platz frei ist (die längere Liste gilt). */
    const w = imFenster(nLokal >= nBlob ? lokalListe : blobListe, jetztMs, g.fenster, Math.max(1, erlaubt));
    return { frei: false, wartet: Math.min(g.fenster, Math.max(1, w.wartet)), n, grenze: g.versuche, fenster: g.fenster, uebrig: 0 };
  } catch {
    return zu("nicht lesbar", 60);
  }
}

/**
 * Nur die Vermerke dieses einen Versuchs bei Ziel und Gesamt zurücknehmen
 * (WP-47) — nicht den Zähler der Herkunft. Für einen GÜLTIGEN Code, der an
 * einer Lastgrenze abgewiesen wurde (Review-Auflage M1): Er war kein
 * Rateversuch und soll den Betrieb (Ziel) und den Dienst (Gesamt) nicht
 * füllen; die Herkunft aber bleibt gezählt, denn entlastet wird sie nur bei
 * einer gelungenen Anmeldung.
 * @param {{zurueck?: string[]}|undefined} b  Ergebnis von bremse()
 */
export async function vermerkeZuruecknehmen(b) {
  if (!b || !Array.isArray(b.zurueck)) return;
  const s = takt();
  for (const k of b.zurueck) await s.delete(k).catch(() => {});
}

/**
 * W190 (Betreiberentscheidung F5, Option 1): Eine GELUNGENE Einlösung nimmt nur ihre eigenen Vermerke zurück — in der
 * Herkunft (der eigene Versuchsvermerk der Ablage und genau ein Zeitstempel im Prozessspeicher) und im Gesamtzähler.
 * Anders als entlasten() bleiben fremde und frühere Fehlversuche derselben Herkunft gezählt, eine bestehende Sperre und
 * die Sperrstufe bleiben stehen; die Gesamtgrenze selbst bleibt unverändert. Ein atomarer Zähler (REDIS_REST_URL/REDIS_REST_TOKEN) wird
 * nicht verringert (dort zählt die gelungene Einlösung weiter, im Zweifel streng).
 * @param {any} b Ergebnis von bremse() mit frei === true
 */
export async function eigeneVermerkeZuruecknehmen(b) {
  if (!b || (b.frei !== true && !(b.fehler && b.grund === "zu viele Versuche"))) return;
  await vermerkeZuruecknehmen(b);
  const e = b.eigen;
  if (!e || typeof e !== "object") return;
  if (typeof e.herkunft === "string") await takt().delete(e.herkunft).catch(() => {});
  if (typeof e.lokal === "string" && e.zeit !== null && e.zeit !== undefined) {
    const eintrag = lokal.get(schluesselKappen(e.lokal));
    if (eintrag && Array.isArray(eintrag.zeiten)) {
      const i = eintrag.zeiten.lastIndexOf(e.zeit);
      if (i >= 0) eintrag.zeiten.splice(i, 1);
    }
  }
}

/** Nach einer erfolgreichen Anmeldung den Zähler zurücksetzen. */
export async function entlasten(art, kennung, b) {
  if (!eigenSchluessel(GRENZEN, art)) return;
  const g = GRENZEN[art];
  /* Die Vermerke dieses Versuchs für Ziel und Gesamt (WP-47). Bis dahin zählten
     gelungene Anmeldungen dort mit: 40 je Betrieb und fünf Minuten sind für
     Fehlversuche reichlich und für einen Schichtbeginn viel zu wenig. Genau
     die eigenen Vermerke werden zurückgenommen, nie die anderer Versuche —
     Fehlversuche bleiben gezählt. */
  await vermerkeZuruecknehmen(b);
  const fenster = fensterLage(Date.now(), g.fenster).index;
  /* Alle drei Zähler zurücksetzen, auch den prozesslokalen. In einem
     dauerhaften Prozess (eigener Server statt kurzlebiger Funktionsinstanz)
     zählte er sonst erfolgreiche Anmeldungen weiter mit und sperrte nach
     acht Anmeldungen hinter derselben Adresse — Büro, Station, Wache — auch
     die richtigen. Das vorige Fenster zählt gleitend mit, also wird es mit
     entlastet. */
  await zaehlerLeeren(takt(), art, kennung, fenster);
  lokalGesperrt.delete(schluesselKappen(`${art}:${kennung}`));
  try {
    await takt().delete(`sperre:${art}:${kennung}`);
    /* Auch die Steigerungsstufe zurücksetzen — wer sich erfolgreich
       anmeldet, hat sich offenbar nur vertippt. */
    await takt().delete(`stufe:${art}:${kennung}`);
  } catch { /* egal */ }
}

/** Antwort bei Überschreitung — mit Wartezeit, damit ein ehrlicher Aufrufer weiß, wann wieder. */
export const zuVielAntwort = (wartet) => {
  const w = Number.isFinite(Number(wartet)) && Number(wartet) > 0 ? Math.ceil(Number(wartet)) : 1;
  return new Response(JSON.stringify({
    fehler: "zu viele Anfragen",
    text: `Bitte in ${w > 60 ? `${Math.ceil(w / 60)} Minuten` : `${w} Sekunden`} erneut versuchen.`,
    wartet: w,
  }), { status: 429, headers: {
    "content-type": "application/json; charset=utf-8",
    "retry-after": String(w),
    "cache-control": "no-store",
  } });
};

/* --------------------------------------------------------------------------
   PROTOKOLL
   Wenn ein Betrieb sagt „der Plan war weg", braucht es eine Spur. Ohne
   personenbezogene Daten: kein Name, keine Adresse im Klartext, kein
   Planinhalt. Nur wer (als Kürzel), was, wann, mit welchem Ausgang.
   -------------------------------------------------------------------------- */

export const SPUR_TAGE = 30;

/**
 * Die Adresse einer Anfrage, wie sie in ein Protokoll oder die Konsole darf:
 * Der Pfad eines Kalender-Feeds trägt das Geheimnis (/kalender/feed/<geheim>.ics,
 * ein Bearer-Zugang) — er wird geschwärzt, die Abfrage (?…) fällt immer weg.
 * WP-24, Review-Befund 9: server.mjs schrieb bei einer Ausnahme req.url ungekürzt.
 * @param {unknown} url  req.url (Pfad mit Abfrage) oder eine volle Adresse
 * @returns {string}
 */
export function adresseFuersProtokoll(url) {
  const roh = String(url ?? "");
  const ohneAbfrage = roh.split(/[?#]/)[0];
  return ohneAbfrage.replace(/(\/kalender\/+feed\/+).*$/i,"$1[geschwärzt]").slice(0, 300);
}

/**
 * Ein Eintrag ins Protokoll.
 *
 * `wer` ist neu und beantwortet die Frage, die ein Protokoll beantworten
 * muss: Wer hat das getan? Bis hierher stand dort nur die Kennung — und
 * die ist bei einer angemeldeten Sitzung der Betrieb, nicht die Person.
 * Bei einem Streit über eine Änderung ließ sich damit sagen, aus welchem
 * Betrieb sie kam, aber nicht von wem.
 *
 * Was hineingehört: Rolle, Personenkennung, Weg und Verfahren, und die
 * Herkunft als Kürzel. Was nicht: Namen, Adressen, Zugangscodes,
 * Sitzungsmerkmale, Planinhalte. Die Personenkennung ist betriebsintern
 * („p7") und für sich genommen keine Angabe über einen Menschen.
 *
 * @param {string} art
 * @param {string} kennung
 * @param {string} ausgang
 * @param {string} [zusatz]
 * @param {{rolle?: string, person?: (string|number|null), weg?: string,
 *          verfahren?: string, herkunft?: string, mandantId?: string, tag?: string}} [wer]
 * @returns {Promise<boolean>} ob die Zeile geschrieben wurde. Wirft nie — wer darauf angewiesen ist, dass eine Zeile
 *   wirklich steht (WP-I16, Sicherheitssperre: „begonnen“/Ergebnis), wertet den Rückgabewert aus; alle anderen ignorieren ihn.
 */
export async function protokoll(art, kennung, ausgang, zusatz, wer) {
  try {
    const jetzt = new Date();
    const tag = jetzt.toISOString().slice(0, 10);
    const zeile = { zeit: jetzt.toISOString(), art, kennung, ausgang,
      /* I13: Fehlertexte tragen mitunter einen Ausschnitt des gelesenen Inhalts (fehlertext.mjs). */
      ...(zusatz ? { zusatz: typeof zusatz === "string" ? fehlerBereinigen(zusatz) : zusatz } : {}),
      ...(wer && wer.rolle ? { rolle: wer.rolle } : {}),
      ...(wer && wer.person !== undefined && wer.person !== null
        ? { person: String(wer.person).slice(0, 40) } : {}),
      ...(wer && wer.weg ? { weg: String(wer.weg).slice(0, 60) } : {}),
      /* Der Tag eines Vorgangs (WP-16, Nachtrag N7): eigenes Feld statt im Text — für die Auskunft nach
         Art. 15 (protokollZurPerson) vollständig, in der Betreiber-Lage entfernt (spurFuerBetreiber). */
      ...(wer && typeof wer.tag === "string" && /^\d{4}-\d{2}-\d{2}$/.test(wer.tag) ? { tag: wer.tag } : {}),
      /* Der Betrieb (WP-26): Personenkennungen gelten je Betrieb. Ohne ihn
         ließ sich eine Zeile in einem Raum mit mehreren Betrieben nicht
         der richtigen Person zuordnen (Auskunft nach Art. 15). */
      ...(wer && wer.mandantId ? { mandantId: String(wer.mandantId).slice(0, 80) } : {}),
      ...(wer && wer.verfahren ? { verfahren: wer.verfahren } : {}),
      /* Ohne Pfeffer kein Kürzel (S-8 Nachtrag): ungesalzen wäre es über alle IPv4-Adressen umkehrbar. */
      ...(wer && wer.herkunft && ipSchluessel() ? { herkunft: adressKuerzel(wer.herkunft) } : {}) };
    /* Eine Datei je Tag und Art — das hält die Einträge klein und macht
       das Aufräumen zu einem Löschvorgang statt einer Suche. */
    /* Ein Blob je Eintrag statt eines Arrays je Tag.

       Vorher wurde das Tagesarray gelesen, ergänzt und zurückgeschrieben —
       zwei gleichzeitige Anfragen, ein verlorener Eintrag. Ein Protokoll,
       das ausgerechnet bei einem Ansturm Einträge verliert, ist dann am
       unzuverlässigsten, wenn man es braucht.

       Der Zufall im Namen verhindert Kollisionen; sortiert wird beim Lesen
       über die Zeit im Eintrag. */
    const marke = `${jetzt.getTime().toString(36)}${randomBytes(5).toString("hex")}`;
    await spur().setJSON(`${tag}/${art}/${marke}`, zeile);
    return true;
  } catch { /* Protokollieren darf nie eine Anfrage scheitern lassen */ return false; }
}

/** Was ist in den letzten Tagen passiert? Für die Betreiberkonsole. */
export async function spurLesen(tage) {
  const out = [];
  const heute = new Date();
  for (let i = 0; i < (tage || 7); i++) {
    const d = new Date(heute.getTime() - i * 86400000).toISOString().slice(0, 10);
    /* Bewusst ausgeschlossen: „lesen“ und „auskunft“ (W170 / F18: pruefungen/w170-f18-br-lesen.test.js).
       FB5-02 (inkl. Nachzug info/ki): Altplan-Upload (f7b, weißlistenbereinigt) und KI-Hilfe-Gateway (weißlistenbereinigt). */
    for (const art of ["anmelden", "anmelden-konto", "betrieb-waehlen", "csv-export", "demo", "demos", "einladung", "einrichten",
      "fehler", "import", "info", "ki", "kontakt", "konto-sitzung", "loeschbuch", "loeschen", "loeschlauf", "lohnfreigabe",
      "moduldaten", "passwort-setzen", "passwort-vergessen", "passwort-zuruecksetzen", "planhistorie",
      "registrierung", "rueckmeldung", "schreiben", "sicherung", "sicherungsschluessel", "starten",
      "verifizieren", "vertretung", "verwalter", "vollausgabe", "widerrufstand", "zugaenge", "zugang",
      "zustellen", "zweifaktor"]) {
      try {
        /* Altbestand: ein Array je Tag und Art. */
        const z = await spur().get(`${d}/${art}`, { type: "json" });
        if (Array.isArray(z)) out.push(...z);
      } catch { /* nicht vorhanden */ }
      try {
        const { blobs } = await spur().list({ prefix: `${d}/${art}/` });
        /* Deckel je Tag und Art, damit ein Ansturm die Konsole nicht sprengt. */
        for (const b of blobs.slice(0, 2000)) {
          const z = await spur().get(b.key, { type: "json" });
          if (z) out.push(z);
        }
      } catch { /* nicht vorhanden */ }
    }
  }
  return out.sort((a, b) => b.zeit.localeCompare(a.zeit));
}

/**
 * Eine Protokollzeile, wie sie der Betreiber in der Lage sieht (WP-14b, M1). Der Betreiber ist
 * Auftragsverarbeiter: keine Personenkennung (`person`), im Zusatz keine Person|Tag-Schlüssel, keine
 * Uhrzeiten (Ist-Zeiten) und keine Schutzkennungen (Mutterschutz/Jugendschutz, Art. 9 DSGVO). Gilt auch
 * für Zeilen, die vor diesem Nachtrag geschrieben wurden (bis zu SPUR_TAGE alt). Die gespeicherte Zeile
 * bleibt unverändert — die Auskunft nach Art. 15 (auskunft.mjs) liest sie direkt.
 * @param {any} z
 * @returns {any}
 */
export function spurFuerBetreiber(z) {
  if (!z || typeof z !== "object") return z;
  const rest = { ...z };
  delete rest.person;
  delete rest.tag;                                                      // WP-16, Nachtrag N7: kein Tag in der Betreiber-Lage
  /* W250: Wessen Austritt sich wie geändert hat, geht den Betreiber nichts an. */
  if (rest.ausgang === "austritt") rest.zusatz = "Austritt geändert";
  if (typeof rest.zusatz === "string") {
    rest.zusatz = rest.zusatz
      .replace(/\s*·\s*Hinweise:\s*[A-Z_,]+/g, " · Hinweise")
      .replace(/\b(MUTTERSCHUTZ|JUGENDSCHUTZ)\b/g, "Schutzhinweis")
      .replace(/[^\s|:]+\|\d{4}-\d{2}-\d{2}/g, "…")
      /* WP-16b: Altzeilen nannten den Tag im Text (`stempeln start 2026-11-02: …`) — ein bloßer Tag wird beim
         Lesen geschwärzt; ein Monat (JJJJ-MM) bleibt. */
      .replace(/\d{4}-\d{2}-\d{2}/g, "…")
      .replace(/\b([01]?\d|2[0-3]):[0-5]\d\b/g, "…");
  }
  return rest;
}

/**
 * Einträge der Spur, deren Tag (UTC, erster Schlüsselteil) vor dem Stichtag `jetzt − SPUR_TAGE` liegt.
 * `trocken`: nur zählen. Ein Fehler wird zurückgegeben, nicht verschluckt (RECHT-1 R-06): Vorher endete
 * jeder Fehler still in `catch {}`, ein Ausfall war von „nichts fällig“ nicht zu unterscheiden.
 * Schlüssel ohne Tag am Anfang (JJJJ-MM-TT) bleiben unberührt.
 * @param {{ jetzt?: Date, trocken?: boolean, abbruch?: () => boolean }} [o]
 * @returns {Promise<{ faellig: number, geloescht: number, fehler: string|null, abgebrochen?: boolean }>}
 */
export async function spurAufraeumen({ jetzt = new Date(), trocken = false, abbruch = () => false } = {}) {
  const erg = { faellig: 0, geloescht: 0, fehler: /** @type {string|null} */ (null) };
  if (abbruch()) return { ...erg, abgebrochen: true };
  try {
    const grenze = new Date(jetzt.getTime() - SPUR_TAGE * 86400000).toISOString().slice(0, 10);
    const { blobs } = await spur().list();
    for (const b of blobs) {
      if (abbruch()) return { ...erg, abgebrochen: true };
      const tag = String(b.key).split("/")[0];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tag) || tag >= grenze) continue;
      erg.faellig += 1;
      if (trocken) continue;
      await spur().delete(b.key);
      erg.geloescht += 1;
    }
  } catch (e) { erg.fehler = String((e && /** @type {any} */ (e).message) || e).slice(0, 160); }
  return erg;
}

/* --------------------------------------------------------------------------
   NOTBREMSE — eine Grenze, die ohne Ablage auskommt

   `bremse()` verlässt sich auf die Ablage. Bei dieser Nachprüfung kam heraus,
   dass ein Ausfall dort schlimmer ist als gedacht: Die Bremse wirft nicht,
   sie zählt still null. Ein Verzeichnis, das keines ist, liefert beim Lesen
   „nicht vorhanden"; `versucheZaehlen` gibt 0 zurück, `versuchVermerken`
   schluckt seinen Fehler. Es gibt also kein Signal, an dem sich ein Ausfall
   erkennen ließe — die Grenze je Ziel und die Gesamtgrenze sind dann blind,
   ohne dass es jemand merkt. Der `fehler`-Fall in `bremse()` deckt nur, was
   wirklich wirft.

   Seit WP-46 werfen `versucheZaehlen` und `versuchVermerken`, und `bremse()`
   lässt bei keinem Ablagefehler mehr durch: Ein Lesefehler der Sperre gilt
   als Sperre, jeder andere Fehler zählt im Prozessspeicher weiter. Was bleibt: Eine Ablage, die „nicht vorhanden“ liefert
   statt zu werfen, bemerkt auch sie nicht — und degradiert zählt sie nur je
   Herkunft, nicht je Ziel und gesamt. Für beides bleibt diese Grenze.

   Übrig bleibt dann der prozesslokale Zähler der Hauptbremse, und der zählt
   je Herkunft. Ein verteilter Versuch aus hundert Adressen hätte damit
   hundertmal acht scrypt-Durchläufe frei — und scrypt ist mit rund 32 MB und
   Rechenzeit je Versuch genau das, was man nicht verschenkt.

   Deshalb diese zweite Grenze. Sie zählt ausschließlich im Prozessspeicher:
   keine Datei, kein Fremddienst, kein Netz — sie kann nicht ausfallen,
   solange der Prozess läuft. Und sie gilt IMMER, nicht erst bei einem
   erkannten Ausfall: einen erkennbaren Ausfall gibt es nicht.

     je Herkunft   20 je fünf Minuten — über der gewöhnlichen Grenze von 8,
                   also im Normalbetrieb unsichtbar.
     gesamt        200 je fünf Minuten für den ganzen Dienst.

   Damit die Gesamtgrenze niemanden trifft, der sich richtig anmeldet, wird
   sie bei jeder gelungenen Anmeldung um diesen Versuch entlastet
   (`notentlasten`). Gezählt bleibt im Ergebnis, was fehlschlug.
   Zweihundert Fehlversuche in fünf Minuten für den ganzen Dienst sind für
   ehrliche Nutzung reichlich und für einen Angriff wenig: Der schlimmste Fall
   ist damit beziffert — rund zweihundert scrypt-Durchläufe je Fenster und
   Prozess — statt offen.

   Was sie nicht kann: über mehrere Instanzen hinweg zählen. Für diese
   Anwendung ist das kein Verlust — sie läuft als genau ein Node-Prozess je
   Container (deploy/compose.yml). Wer mehrere Instanzen fährt, braucht
   REDIS_REST_URL und REDIS_REST_TOKEN; erst dann ist auch die Hauptbremse
   über Instanzgrenzen hinweg verlässlich.
   -------------------------------------------------------------------------- */

/** @type {Record<string, {versuche: number, fenster: number, gesamt: number}>} */
export const NOTGRENZEN = {
  "anmelden-konto": { versuche: 20, fenster: 300, gesamt: 200 },
  /* Zugangscode (daten.mjs, /api/anmelden). Kein scrypt, aber ein einziger
     Treffer öffnet einen ganzen Betrieb. Je Herkunft wie beim Konto;
     gesamt wie WEITERE.anmelden.gesamt — im Normalbetrieb unsichtbar. */
  anmelden: { versuche: 20, fenster: 300, gesamt: 400 },
};

/** Der Zähler der Notbremse. Eigene Karte, damit sie sich mit der Zählung der
    Hauptbremse nicht vermischt. */
const not = new Map();

/** `bis`: Ende des NÄCHSTEN Fensters — dort zählt der Eintrag noch gleitend
    als „voriges“ mit. */
function notZaehlen(schluessel, bis, schritt = 1) {
  schluessel = schluesselKappen(schluessel);
  const jetzt = Date.now();
  const eintrag = not.get(schluessel);
  if (!eintrag || eintrag.bis < jetzt) {
    if (schritt < 0) return 0;
    not.set(schluessel, { n: schritt, bis });
    if (not.size > 500) for (const [k, v] of not) if (v.bis < jetzt) not.delete(k);
    return schritt;
  }
  eintrag.n = Math.max(0, eintrag.n + schritt);
  return eintrag.n;
}

function notLesen(schluessel) {
  schluessel = schluesselKappen(schluessel);
  const eintrag = not.get(schluessel);
  return eintrag && eintrag.bis >= Date.now() ? eintrag.n : 0;
}

/**
 * Die Grenze, die ohne Ablage gilt. Synchron und ohne Wirkung außerhalb des
 * Prozesses.
 *
 * `nurHerkunft` (ABN-S2-a): nur je Herkunft zählen und prüfen, die Gesamtgrenze weder zählen noch prüfen — allein für
 * einen bereits als gültig erkannten Betreibercode; die Rücknahme dazu ist notentlasten(…, {nurHerkunft: true}).
 *
 * @param {string} art
 * @param {string} kennung
 * @param {{nurHerkunft?: boolean}} [optionen]
 * @returns {{frei: boolean, wartet?: number, dimension?: string}}
 */
export function notbremse(art, kennung, { nurHerkunft = false } = {}) {
  if (!eigenSchluessel(NOTGRENZEN, art)) return { frei: false, wartet: 60, dimension: "unbekannt" };
  const g = NOTGRENZEN[art];
  const ms = Date.now();
  const jetzt = Math.floor(ms / 1000);
  const lage = fensterLage(ms, g.fenster);
  const f = lage.index;
  const bis = lage.ende + g.fenster * 1000;
  const wartet = g.fenster - (jetzt % g.fenster);

  /* Gleitend wie die Hauptbremse: das vorige Fenster zählt anteilig mit. */
  const eigene = gewichtet(notZaehlen(`${art}:${kennung}:${f}`, bis),
    notLesen(`${art}:${kennung}:${f - 1}`), lage.anteil);
  if (eigene > g.versuche) return { frei: false, wartet, dimension: "herkunft" };
  if (nurHerkunft) return { frei: true };
  const alle = gewichtet(notZaehlen(`${art}:gesamt:${f}`, bis),
    notLesen(`${art}:gesamt:${f - 1}`), lage.anteil);
  if (alle > g.gesamt) return { frei: false, wartet, dimension: "gesamt" };
  return { frei: true };
}

/**
 * Einen Versuch zurücknehmen — nach einer gelungenen Anmeldung.
 *
 * Ohne das wäre die Gesamtgrenze eine Grenze für ALLE Anmeldungen, auch die
 * richtigen: Ein Schichtwechsel, bei dem sich zweihundert Menschen in fünf
 * Minuten anmelden, würde ausgebremst. Mit dem Zurücknehmen zählt am Ende,
 * was fehlgeschlagen ist.
 *
 * @param {string} art
 * @param {string} kennung
 */
export function notentlasten(art, kennung, { nurGesamt = false, nurHerkunft = false } = {}) {
  if (!eigenSchluessel(NOTGRENZEN, art)) return;
  const g = NOTGRENZEN[art];
  const lage = fensterLage(Date.now(), g.fenster);
  const f = lage.index;
  const bis = lage.ende + g.fenster * 1000;
  /* Zurückgenommen wird im laufenden Fenster; lag der Versuch noch im
     vorigen (Anmeldung über die Grenze hinweg), dort. `nurGesamt`
     (Review-Auflage M1): ein gültiger Code an einer Lastgrenze — der Dienst
     wird entlastet, die Herkunft nicht. `nurHerkunft` (ABN-S2-a): Gegenstück zu notbremse(…, {nurHerkunft: true}) —
     der Gesamtzähler wurde nicht erhöht und wird deshalb nicht verringert (sonst nähme ein Betreiber fremde
     Fehlversuche aus der Gesamtgrenze). */
  const schluessel = nurGesamt ? [`${art}:gesamt`]
    : nurHerkunft ? [`${art}:${kennung}`] : [`${art}:${kennung}`, `${art}:gesamt`];
  for (const k of schluessel) {
    if (notLesen(`${k}:${f}`) > 0) notZaehlen(`${k}:${f}`, bis, -1);
    else notZaehlen(`${k}:${f - 1}`, bis, -1);
  }
}

/* --------------------------------------------------------------------------
   GÜLTIGE CODES TROTZ SPERRE — UND WAS DAS KOSTEN DARF (SI-P7)

   Die Bremse beim Anmelden zählt jeden Versuch VOR der Codeprüfung. Hinter einem
   Stations-NAT (eine Adresse für alle) reichte deshalb eine Person mit
   Tippfehlern, um die Herkunft zu sperren, und danach wurde auch der GÜLTIGE
   Code abgewiesen. Ebenso füllten Fehlversuche aus vielen Adressen die Grenze
   des ganzen Dienstes, und dann kam niemand mehr hinein.

   Jetzt (daten.mjs, anmelden): Ein nutzbarer Zugangscode — gefunden, nicht
   gesperrt, nicht abgelaufen, bekannte Rolle, KEIN Betreibercode — läuft an
   Sperre, Betriebsgrenze und Dienstgrenze vorbei und zählt dort nicht mit.
   Gezählt werden nur Fehlversuche. Eine gelungene Anmeldung nimmt Fehlversuche
   ausdrücklich NICHT zurück: Wer sonst Fehlversuche mit einer eigenen gültigen
   Anmeldung abwechselte, setzte den Zähler jedes Mal zurück und riete ohne Ende.

   Was dabei nicht verloren gehen darf: Während einer Sperre gibt es für
   Fehlversuche keine Zählung mehr (sie werden sofort abgewiesen). Ein Treffer
   würde jetzt aber durchkommen — die Sperre allein bremst das Raten also nicht
   mehr. Darum zählt jede abgewiesene Anfrage weiter (Sperrversuch):

     je Herkunft   mehr als SPERRVERSUCHE.herkunft.versuche abgewiesene Anfragen
                   in EINER Sperre → diese Herkunft bleibt bis zum Ende dieser
                   Sperre hart gesperrt, auch für gültige Codes.
     im ganzen     mehr als SPERRVERSUCHE.gesamt.versuche in einem Fenster (jede
     Dienst        Herkunft trägt höchstens versuche + 1 bei) → die Durchlässigkeit
                   gilt für niemanden mehr, bis das Fenster endet (der Dienst
                   steht unter verteiltem Raten; dann gilt wieder das alte Bild).

   Betreibercodes sind ausgenommen: Sie tragen den zweiten Faktor, und dessen
   Fehlversuche bremst genau diese Bremse. Seit ABN-S2-a zählt ein gültiger
   Betreibercode nur noch je Herkunft (nicht Ziel, nicht Gesamt) — unter genau
   den Bedingungen dieses Abschnitts (gueltigeDurchlassen nach
   sperrAuswertungenAbwarten); die Sperre der Herkunft bleibt für ihn bestehen.

   Gleichzeitige Anfragen (Review SI-P7, HOCH): Ein Fehlversuch wird erst gezählt,
   NACHDEM bremse() geantwortet hat — eine Platte später. Ein Bündel aus 200
   unbekannten Codes und einem Treffer wurde so vollständig ausgewertet, bevor
   die harte Sperre stand, und der Treffer kam durch. Deshalb meldet jede Anfrage,
   die den Weg über die Bremse nimmt, ihre Auswertung SYNCHRON an
   (sperrAuswertungBeginnen: nach dem Nachschlagen des Codes, aber ohne await
   zwischen ihrer Entscheidung und der Anmeldung — die Reihenfolge der Antworten
   legt der Zeitpunkt der Entscheidung fest, das Nachschlagen verrät nichts),
   und ein nutzbarer Code
   wartet, bis alle vorher angemeldeten Auswertungen derselben Herkunft gezählt
   sind (sperrAuswertungenAbwarten), bevor gueltigeDurchlassen entscheidet. Damit
   gilt auch unter Last: Ein Treffer kommt nur durch, wenn bei seiner
   Entscheidung jeder früher entschiedene Fehlversuch dieser Herkunft gezählt ist
   und die Grenze nicht gerissen hat. Gültige Anmeldungen zählen dabei weiter
   nicht; sie warten nur auf die Fehlversuche VOR ihnen (keine Aushungerung durch
   nachfolgende).

   Prozessspeicher, wie die Notbremse (ein Prozess je Container, siehe oben);
   kein Fremddienst nötig, kein Eintrag in der Ablage.
   -------------------------------------------------------------------------- */

export const SPERRVERSUCHE = {
  /* Je SPERRE (nicht je Zeitfenster): mehr abgewiesene Anfragen als hier, und die Herkunft ist bis zum Ende dieser Sperre
     hart gesperrt. Der auslösende Versuch ist schon Sperrversuch Nr. 1, hart wird es mit Nr. 9, dessen Code noch ausgewertet
     ist. Zusammen mit den acht freien Fehlversuchen vor der Sperre sind das höchstens 17 Rateversuche je Sperre (W123). */
  herkunft: { versuche: 8 },
  /* Im ganzen Dienst je Fenster. Jede Herkunft trägt höchstens herkunft.versuche + 1 je SPERRE dazu. Das bremst eine
     einzelne Quelle auch bei voller Dienstgrenze: Weist bremse() über `ziel`/`gesamt` oder die Notbremse ab, ist `wartet` kurz
     (ab 1 s); die gezählte Sperre endet dann trotzdem frühestens nach GRENZEN.anmelden.sperre (W125, vorher begann
     sperrStand nach 1 s bei null, W123). Eine einzelne Quelle trägt so höchstens 9 je Sperre bei und reißt den Deckel nicht. */
  gesamt: { versuche: 1200, fenster: 300 },
  /* Höchstens so viele Herkünfte mit laufender Sperrzählung im Speicher (Review SI-P7, NIEDRIG). Darüber steht der Dienst unter
     verteiltem Raten aus sehr vielen Herkünften (/64): Die Durchlässigkeit gilt dann für niemanden mehr bis zum Ende des
     Fensters (fail-closed, wie der Dienst-Deckel) — statt die Karte ohne Grenze wachsen zu lassen. */
  speicher: 100000,
  /* So lange wartet ein nutzbarer Code höchstens auf die Zählung der Fehlversuche vor ihm; danach nimmt er den Weg über die
     Bremse wie jeder Fehlversuch (gleiche Antwort, gezählt). */
  warteGrenzeMs: 10000,
};

/** Kennung → Ende (ms) der harten Sperre. */
const hartBis = new Map();
/** Kennung → { n: abgewiesene Anfragen in der laufenden Sperre, bis: Ende dieser Sperre (ms) }. */
const sperrStand = new Map();
let hartGesamtBis = 0;
/* Aufräumen erst, wenn die Karte über diese Marke wächst; danach liegt die Marke beim Doppelten des Rests. So kostet das
   Aufräumen im Mittel O(1) je Aufruf, auch wenn viele Einträge noch laufen (vorher O(n) bei JEDEM Aufruf über 500). */
let raeumenAb = 500;
/** Zeitpunkt (ms) des letzten Aufräumens — begrenzt das Aufräumen einer vollen Karte auf einmal je Sekunde. */
let zuletztGeraeumt = 0;

/**
 * Eine abgewiesene Anfrage (Sperre, Betriebs-, Dienst- oder Notgrenze) weiterzählen.
 * @param {string} kennung  die Kennung der Herkunft (kennung(req, null))
 * @param {number} [wartet]  wie lange die Sperre noch läuft (Sekunden)
 * @param {{ohneEigeneSperre?: boolean}} [optionen]  ohneEigeneSperre: abgewiesen über Ziel, Gesamt oder die Notbremse, nicht
 *   über eine Sperre der Herkunft. Dann endet die gezählte Sperre frühestens nach GRENZEN.anmelden.sperre (W125).
 * @returns {{hart: boolean, gesamtHart: boolean}}
 */
export function sperrversuchZaehlen(kennung, wartet = 300, { ohneEigeneSperre = false } = {}) {
  const ms = Date.now();
  const he = SPERRVERSUCHE.herkunft, ge = SPERRVERSUCHE.gesamt;
  /* W125 (docs/acc45/DECKEL-HERKUNFT.md, Variante A): Eine globale Abweisung meldet nur, wann ihr Fenster Platz hat (ab 1 s).
     Ohne Mindestdauer begann sperrStand danach bei null, und eine einzelne Herkunft riss den Dienst-Deckel, solange eine
     Flotte die Gesamtgrenze voll hielt. Eine Abweisung über die eigene Sperre behält deren Restlaufzeit (nicht strenger). */
  const sekunden = Math.max(1, Math.floor(wartet), ohneEigeneSperre ? GRENZEN.anmelden.sperre : 0);
  const bis = ms + sekunden * 1000;
  const gl = fensterLage(ms, ge.fenster);
  /* Dieselbe Sperre: solange die gezählte noch läuft. Ihr Ende steht fest und wandert nicht mit (Review SI-P7, MITTEL): Bei
     ausgefallener Zählerablage meldet bremse() je Anfrage „noch g.sperre Sekunden“ — ein Ende, das mit jeder Anfrage
     weiterrückt. Früher erkannte man dieselbe Sperre am Ende ±2 s; der Zähler begann dann alle zwei Sekunden neu, die Sperre
     wurde nie hart, und eine Herkunft konnte dauerhaft raten und allein den Dienst-Deckel füllen. Erst nach dem Ende der
     gezählten Sperre beginnt eine neue bei null. */
  let st = sperrStand.get(kennung);
  if (!st || st.bis < ms) {
    /* Aufräumen (Review 3): unterhalb der Obergrenze an der wachsenden Marke; ist die Karte voll, vor JEDER Überlaufprüfung —
       höchstens einmal je Sekunde, damit eine volle Karte mit lauter laufenden Einträgen nicht jeden Aufruf O(n) kostet. Vorher
       stieg die Marke über die Obergrenze, der Überlaufzweig kehrte vorher zurück, und Abgelaufenes wurde nie mehr entfernt:
       Die Durchlässigkeit blieb bis zum Neustart aus statt bis zum Fensterende. */
    const voll = sperrStand.size >= SPERRVERSUCHE.speicher;
    if ((!voll && sperrStand.size >= raeumenAb) || (voll && ms - zuletztGeraeumt >= 1000)) {
      for (const [k, v] of sperrStand) if (v.bis < ms) sperrStand.delete(k);
      for (const [k, v] of hartBis) if (v < ms) hartBis.delete(k);
      zuletztGeraeumt = ms;
      raeumenAb = Math.min(SPERRVERSUCHE.speicher, Math.max(500, 2 * sperrStand.size));
    }
    if (!sperrStand.has(kennung) && sperrStand.size >= SPERRVERSUCHE.speicher) {
      /* Überlauf: nicht vergessen (fail-open), sondern die Durchlässigkeit für alle bis zum Fensterende abschalten. */
      hartGesamtBis = Math.max(hartGesamtBis, gl.ende);
      return { hart: true, gesamtHart: true };
    }
    st = { n: 0, bis };
    sperrStand.set(kennung, st);
  }
  st.n++;
  if (st.n > he.versuche) hartBis.set(kennung, Math.max(hartBis.get(kennung) || 0, st.bis));
  /* Der Dienst-Zähler nimmt von jeder Herkunft nur die ersten herkunft.versuche + 1 Versuche je Sperre. */
  if (st.n <= he.versuche + 1) {
    const alle = gewichtet(notZaehlen(`sperrv:gesamt:${gl.index}`, gl.ende + ge.fenster * 1000),
      notLesen(`sperrv:gesamt:${gl.index - 1}`), gl.anteil);
    if (alle > ge.versuche) hartGesamtBis = Math.max(hartGesamtBis, gl.ende);
  }
  return { hart: (hartBis.get(kennung) || 0) > ms, gesamtHart: hartGesamtBis > ms };
}

/**
 * Darf ein nutzbarer Zugangscode von dieser Herkunft an den Grenzen vorbei? Ohne Wirkung, zählt nichts.
 * Vorher sperrAuswertungenAbwarten(kennung) — sonst fehlen die Fehlversuche, die gerade noch in bremse() stecken.
 * @param {string} kennung
 * @returns {boolean}
 */
export function gueltigeDurchlassen(kennung) {
  const ms = Date.now();
  if (hartGesamtBis > ms) return false;
  return !((hartBis.get(kennung) || 0) > ms);
}

/* --------------------------------------------------------------------------
   ABN-S2-a STUFE 2 — bekannte Herkunft für Betreiber und Leitungen
   (Betreiberfreigabe 13.12.; SICHERHEITSBEWERTUNG-ABN-A2-S2.md §4.8, §4.9)

   Ist der Dienst-Deckel gerissen (Stufe 2), lässt gueltigeDurchlassen niemanden
   mehr vorbei. Eine Ausnahme für JEDE Herkunft wäre ein Ratekanal ohne
   installationsweite Schranke. Diese Ausnahme gilt deshalb nur für Herkünfte,
   von denen aus sich genau dieser Code mit seinem jetzigen zweiten Faktor in
   diesem Prozess schon VOLLSTÄNDIG angemeldet hat (Anker aus Codeschlüssel und
   Faktorkennung; daten.mjs vermerkt nur nach Code UND Faktor). Ein Rater von
   einer fremden Herkunft sieht in Stufe 2 dasselbe wie vorher. Für eine bekannte
   Herkunft bleiben harte Sperre und Bremse je Herkunft Pflicht (8 je 300 s,
   nurHerkunft); der zweite Faktor bleibt Pflicht.

   Alle Grenzen gelten JE CODE (Anker): höchstens `speicher` Herkünfte, je `tage`,
   `versuche` Durchlässe je Fenster. Verdrängt wird nur innerhalb desselben Codes;
   eine gemeinsame Liste oder Grenze ließe berechtigte Nutzer sich gegenseitig
   verdrängen oder aussperren. Gegen unbegrenztes Wachsen eine Obergrenze für
   alle Einträge (`gesamtSpeicher`): Ist sie erreicht, wird nichts Neues
   vermerkt; Vermerktes bleibt. Nur Prozessspeicher, nur gekürzte Kennungen,
   nach einem Neustart leer. Schalter im Code (`aktiv`), mit Release.
   -------------------------------------------------------------------------- */
export const BETREIBER_HERKUNFT = Object.freeze({
  aktiv: true,
  tage: 14,
  speicher: 32,
  versuche: Object.freeze({ versuche: 20, fenster: 300 }),
  gesamtSpeicher: 50000,
});
export const LEITUNG_HERKUNFT = Object.freeze({
  aktiv: true,
  tage: 14,
  speicher: 32,
  versuche: Object.freeze({ versuche: 20, fenster: 300 }),
  gesamtSpeicher: 50000,
});

/**
 * Eine Liste bekannter Herkünfte je Anker.
 * @param {{aktiv: boolean, tage: number, speicher: number, versuche: {versuche: number, fenster: number}, gesamtSpeicher: number}} G
 * @param {string} praefix  Zählerpräfix im Prozessspeicher
 */
function herkunftsListe(G, praefix) {
  /** Anker → { konten: Set, orte: Map(Kennung der Herkunft → Ende ms) }. */
  const anker = new Map();
  /** Kennung der Herkunft → Zahl der Anker, die sie vermerkt haben (billige Vorprüfung). */
  const orte = new Map();
  /** Ablageschlüssel → Set der Anker (Widerruf je Code ohne Durchlauf aller Einträge). */
  const konten = new Map();
  let eintraege = 0;
  /** Frühester Zeitpunkt des nächsten Durchlaufs über alle Anker. */
  let raeumenAb = 0;
  let an = /** @type {boolean} */ (G.aktiv);

  /** @param {string} a @param {string} ort */
  const ortStreichen = (a, ort) => {
    const e = anker.get(a);
    if (!e || !e.orte.delete(ort)) return;
    eintraege--;
    const n = (orte.get(ort) || 1) - 1;
    if (n > 0) orte.set(ort, n); else orte.delete(ort);
  };
  /** @param {string} a */
  const ankerStreichen = (a) => {
    const e = anker.get(a);
    if (!e) return 0;
    const n = e.orte.size;
    for (const ort of [...e.orte.keys()]) ortStreichen(a, ort);
    for (const ko of e.konten) {
      const s = konten.get(ko);
      if (s) { s.delete(a); if (!s.size) konten.delete(ko); }
    }
    anker.delete(a);
    return n;
  };
  /* Abgelaufenes auch fremder Anker, höchstens stündlich: Es zählt sonst bis zum Neustart gegen `gesamtSpeicher`. */
  /** @param {number} ms */
  const raeumen = (ms) => {
    if (ms < raeumenAb) return;
    raeumenAb = ms + 3600000;
    for (const [a, e] of anker) {
      for (const [ort, bis] of e.orte) if (bis <= ms) ortStreichen(a, ort);
      if (!e.orte.size) ankerStreichen(a);
    }
  };
  /** @param {string} kennung */
  const moeglich = (kennung) => {
    const ms = Date.now();
    return an && hartGesamtBis > ms && !((hartBis.get(kennung) || 0) > ms) && orte.has(kennung);
  };
  return {
    /** @param {boolean} wert */
    schalten(wert) { an = wert === true; },
    zuruecksetzen() { this.widerrufen(); an = /** @type {boolean} */ (G.aktiv); },
    /**
     * @param {string} kennung
     * @param {{anker?: string|null, konten?: unknown[]}} [bindung]
     */
    merken(kennung, { anker: a = null, konten: ks0 = [] } = {}) {
      if (!an) return;
      const ks = (Array.isArray(ks0) ? ks0 : []).filter((x) => typeof x === "string" && x);
      if (typeof a !== "string" || !a || !ks.length) return;
      const ms = Date.now();
      raeumen(ms);
      let e = anker.get(a);
      if (e) for (const [ort, bis] of [...e.orte]) if (bis <= ms) ortStreichen(a, ort);
      if (e && !e.orte.size) { ankerStreichen(a); e = undefined; }
      if (!(e && e.orte.has(kennung)) && eintraege >= G.gesamtSpeicher) return;
      if (!e) {
        e = { konten: new Set(), orte: new Map() };
        anker.set(a, e);
      }
      for (const ko of ks) {
        e.konten.add(ko);
        const s = konten.get(ko) || new Set();
        s.add(a);
        konten.set(ko, s);
      }
      ortStreichen(a, kennung);
      while (e.orte.size >= G.speicher) {
        let aeltester = "", frueh = Infinity;
        for (const [ort, bis] of e.orte) if (bis < frueh) { frueh = bis; aeltester = ort; }
        ortStreichen(a, aeltester);
      }
      e.orte.set(kennung, ms + G.tage * 86400000);
      eintraege++;
      orte.set(kennung, (orte.get(kennung) || 0) + 1);
    },
    /** @param {unknown[]} [ks] @returns {number} */
    widerrufen(ks) {
      if (!Array.isArray(ks)) {
        const n = eintraege;
        anker.clear(); orte.clear(); konten.clear(); eintraege = 0; raeumenAb = 0;
        return n;
      }
      let n = 0;
      for (const ko of ks) {
        if (typeof ko !== "string") continue;
        for (const a of [...(konten.get(ko) || [])]) n += ankerStreichen(a);
      }
      return n;
    },
    moeglich,
    /** @param {string} kennung @param {string|null} a @returns {boolean} */
    durchlassen(kennung, a) {
      if (!moeglich(kennung) || typeof a !== "string" || !a) return false;
      const e = anker.get(a);
      const ms = Date.now();
      if (!e || !((e.orte.get(kennung) || 0) > ms)) return false;
      const g = G.versuche;
      const gl = fensterLage(ms, g.fenster);
      const z = `${praefix}:${a.slice(0, 32)}`;
      if (gewichtet(notLesen(`${z}:${gl.index}`), notLesen(`${z}:${gl.index - 1}`), gl.anteil) >= g.versuche) return false;
      notZaehlen(`${z}:${gl.index}`, gl.ende + g.fenster * 1000);
      return true;
    },
  };
}

const betreiberListe = herkunftsListe(BETREIBER_HERKUNFT, "betrh");
const leitungListe = herkunftsListe(LEITUNG_HERKUNFT, "leith");

/**
 * Anker einer Anmeldung: Prüfwert aus Codeschlüssel und Kennung des aktiven Faktors; ohne beides null.
 * @param {unknown} codeSchluessel
 * @param {unknown} faktorKennung
 * @returns {string|null}
 */
export function betreiberAnker(codeSchluessel, faktorKennung) {
  if (typeof codeSchluessel !== "string" || !codeSchluessel || typeof faktorKennung !== "string" || !faktorKennung) return null;
  return createHash("sha256").update(`betreiberherkunft:${codeSchluessel}:${faktorKennung}`).digest("hex");
}

/** Nur für Prüfungen: die Betreiberausnahme ein- oder ausschalten (die Auslieferung liest allein BETREIBER_HERKUNFT.aktiv). @param {boolean} an */
export const betreiberHerkunftPruefen = (an) => betreiberListe.schalten(an);
/** Nach vollständiger Betreiberanmeldung (Code und Faktor) die Herkunft vermerken. @param {string} kennung @param {{anker?: string|null, konten?: unknown[]}} [b] */
export const betreiberHerkunftMerken = (kennung, b) => betreiberListe.merken(kennung, b);
/** Widerruf je Codeschlüssel, ohne Angabe alle; gestrichene Herkünfte. @param {unknown[]} [konten] @returns {number} */
export const betreiberHerkunftWiderrufen = (konten) => betreiberListe.widerrufen(konten);
/** Vorprüfung ohne Wirkung (lohnt das Lesen des Faktors?). @param {string} kennung @returns {boolean} */
export const betreiberStufe2Moeglich = (kennung) => betreiberListe.moeglich(kennung);
/** Stufe 2: gültiger Betreibercode von seiner bekannten Herkunft, Grenze je Code; zählt einen Durchlass. Vorher sperrAuswertungenAbwarten. @param {string} kennung @param {string|null} anker @returns {boolean} */
export const betreiberStufe2Durchlassen = (kennung, anker) => betreiberListe.durchlassen(kennung, anker);

/** Nur für Prüfungen: die Leitungsausnahme ein- oder ausschalten. @param {boolean} an */
export const leitungHerkunftPruefen = (an) => leitungListe.schalten(an);
/** Nach vollständiger Anmeldung einer wirksamen Leitung (Code und Faktor) die Herkunft vermerken. @param {string} kennung @param {{anker?: string|null, konten?: unknown[]}} [b] */
export const leitungHerkunftMerken = (kennung, b) => leitungListe.merken(kennung, b);
/** Widerruf je Codeschlüssel, ohne Angabe alle. @param {unknown[]} [konten] @returns {number} */
export const leitungHerkunftWiderrufen = (konten) => leitungListe.widerrufen(konten);
/** Vorprüfung ohne Wirkung. @param {string} kennung @returns {boolean} */
export const leitungStufe2Moeglich = (kennung) => leitungListe.moeglich(kennung);
/** Stufe 2: gültiger Leitungscode von seiner bekannten Herkunft, Grenze je Code. @param {string} kennung @param {string|null} anker @returns {boolean} */
export const leitungStufe2Durchlassen = (kennung, anker) => leitungListe.durchlassen(kennung, anker);

/** Kennung → Promise, das sich erfüllt, wenn alle bisher angemeldeten Auswertungen dieser Herkunft gezählt sind. */
const auswertungen = new Map();
/** Kennung → Zahl der angemeldeten, noch nicht gezählten Auswertungen (Diagnose und Prüfungen). */
const offen = new Map();

/**
 * Eine Auswertung über die Bremse anmelden — synchron zwischen der Entscheidung der Anfrage und ihrem nächsten await.
 * Die zurückgegebene Funktion meldet sie als gezählt (nach sperrversuchZaehlen bzw. nach einer freien Bremse);
 * mehrfacher Aufruf schadet nicht.
 * @param {string} kennung
 * @returns {() => void}
 */
export function sperrAuswertungBeginnen(kennung) {
  /** @type {(v?: any) => void} */
  let fertig = () => {};
  const eigene = new Promise((r) => { fertig = r; });
  const vorher = auswertungen.get(kennung);
  const kette = vorher ? Promise.all([vorher, eigene]) : eigene;
  auswertungen.set(kennung, kette);
  offen.set(kennung, (offen.get(kennung) || 0) + 1);
  kette.then(() => { if (auswertungen.get(kennung) === kette) auswertungen.delete(kennung); });
  let erledigt = false;
  return () => {
    if (erledigt) return;
    erledigt = true;
    const n = (offen.get(kennung) || 1) - 1;
    if (n > 0) offen.set(kennung, n); else offen.delete(kennung);
    fertig();
  };
}

/**
 * Wie viele Auswertungen dieser Herkunft angemeldet, aber noch nicht gezählt sind.
 * @param {string} kennung
 * @returns {number}
 */
export function sperrAuswertungenOffen(kennung) {
  return offen.get(kennung) || 0;
}

/**
 * Warten, bis alle VOR diesem Aufruf angemeldeten Auswertungen der Herkunft gezählt sind. Spätere zählen nicht dazu.
 * @param {string} kennung
 * @param {number} [grenzeMs]  danach false (fail-closed: der Aufrufer lässt dann nicht durch, sondern bremst wie üblich)
 * @returns {Promise<boolean>}
 */
export async function sperrAuswertungenAbwarten(kennung, grenzeMs = SPERRVERSUCHE.warteGrenzeMs) {
  const kette = auswertungen.get(kennung);
  if (!kette) return true;
  /** @type {any} */
  let uhr;
  const zeit = new Promise((r) => { uhr = setTimeout(() => r(false), grenzeMs); });
  try {
    return await Promise.race([kette.then(() => true), zeit]);
  } finally {
    clearTimeout(uhr);
  }
}

/** Nur für Prüfungen: Zähler und harte Sperren der Sperrversuche leeren. */
export function sperrversuchZuruecksetzen() {
  hartBis.clear();
  sperrStand.clear();
  hartGesamtBis = 0;
  raeumenAb = 500;
  zuletztGeraeumt = 0;
  betreiberListe.zuruecksetzen();
  leitungListe.zuruecksetzen();
  for (const k of [...not.keys()]) if (k.startsWith("sperrv:") || k.startsWith("betrh:") || k.startsWith("leith:")) not.delete(k);
}

/* --------------------------------------------------------------------------
   LASTBREMSE (WP-47) — Grenzen für ehrliche Spitzen, ohne Platte

   Stempeln (je Person, je Raum) und gelungene Anmeldungen (je Betrieb)
   schützen die Rechenleistung des einen Prozesses vor einer Spitze, nicht vor
   einem Angreifer, der etwas erraten will. Deshalb zählen sie nur im
   Prozessspeicher:

     - Kein Vermerk in der Ablage. Die Hauptbremse schrieb je Anfrage eine
       Datei (mit fsync) und las das Verzeichnis; beim Stempeln, das ohnehin
       unter der Raumsperre auf die Platte wartet, ist das genau die Last,
       die ein Schichtwechsel nicht braucht (WP-28: rund 15 fsync je Anfrage).
     - Sie kann nicht ausfallen und nie die Ablage belasten.
     - Ein Neustart leert sie — für eine Lastgrenze ohne Folgen.

   Alles, was etwas Geheimes schützt (Anmelden, Einrichten, zweiter Faktor,
   Zugänge), bleibt bei bremse() mit Ablage, fail-closed (WP-46) und
   Notbremse. Gleitendes Fenster wie dort; nach einer Überschreitung gilt eine
   kurze Sperre (GRENZEN[art].sperre), die der Aufrufer als Retry-After
   weitergibt.
   -------------------------------------------------------------------------- */
/** Sperren der Lastbremse: Schlüssel → Ende (ms). */
const lastSperre = new Map();

/**
 * @param {string} art        Schlüssel in GRENZEN (stempeln, stempeln-raum, anmelden-erfolg)
 * @param {string} kennung
 * @param {number} [versuche] Grenze dieses Aufrufs (Raumdeckel nach Betriebsgröße); sonst GRENZEN[art]
 * @returns {{frei: boolean, wartet?: number, uebrig?: number, neu?: boolean}}
 */
export function lastbremse(art, kennung, versuche) {
  const bekannt = eigenSchluessel(GRENZEN, art);
  const g = bekannt ? GRENZEN[art] : GRENZEN.lesen;
  const artSchluessel = bekannt ? art : `unbekannt:${String(art || "leer").slice(0, 40)}`;
  const grenze = Number.isFinite(versuche) && versuche > 0 ? Math.floor(versuche) : g.versuche;
  const ms = Date.now();
  const lage = fensterLage(ms, g.fenster);
  const f = lage.index;
  const bis = lage.ende + g.fenster * 1000;
  const basis = `last:${artSchluessel}:${kennung}`;
  const bis0 = lastSperre.get(basis);
  if (bis0 && bis0 > ms) return { frei: false, wartet: Math.max(1, Math.ceil((bis0 - ms) / 1000)) };
  const n = gewichtet(notZaehlen(`${basis}:${f}`, bis), notLesen(`${basis}:${f - 1}`), lage.anteil);
  if (n > grenze) {
    /* Wie bremse(): Sperre setzen, Zähler leeren — wer Retry-After befolgt, kommt wieder durch. */
    lastSperre.set(basis, ms + g.sperre * 1000);
    not.delete(schluesselKappen(`${basis}:${f}`));
    not.delete(schluesselKappen(`${basis}:${f - 1}`));
    if (lastSperre.size > 500) for (const [k, v] of lastSperre) if (v < ms) lastSperre.delete(k);
    /* `neu`: Diese Anfrage hat die Sperre gesetzt (Review-Auflage M2). Nur sie
       wird protokolliert — jede weitere Abweisung derselben Sperre schriebe
       sonst eine Protokolldatei und brächte die Plattenlast zurück, die die
       Lastbremse vermeiden soll. Gezählt (/gesund) wird trotzdem jede. */
    return { frei: false, wartet: g.sperre, neu: true };
  }
  return { frei: true, uebrig: Math.max(0, Math.floor(grenze - n)) };
}
