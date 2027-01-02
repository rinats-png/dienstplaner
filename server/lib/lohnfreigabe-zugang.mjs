/* ==========================================================================
   LOHNFREIGABE: ZUGANG, FAKTOR UND WIDERRUFBUCH (S7, W52-Review „Scheinperson“, „Rücksicherung“; Nacharbeit 2)

   Die Personenkennung allein trennt zwei Menschen nicht: Die Leitung kann eine Person der Planung anlegen, sie
   einladen, den Code selbst einlösen oder ein eigenes altes Zweitkonto an sie binden und den zweiten Faktor (etwa über
   /api/einladung/faktorcode) auf ihr eigenes Handy legen. Deshalb hält die Freigabe zusätzlich den ZUGANG fest — den
   persönlichen Zugangscode (Speicherschlüssel des Codes) oder das Konto (accountId) der Sitzung —, nur als gekürzte
   HMAC-Kennung („z1:…“, mit CENTRIC_PFEFFER; ohne Pfeffer keine Kennung, dann keine Freigabe mit Einzelrecht).

   ALTER EINES ZUGANGS (Nacharbeit 2, Befund 1): Es zählt nicht, wie alt ein Konto insgesamt ist, sondern seit wann es an
   DIESEN Betrieb und DIESE Person gebunden ist — beim Code dessen Anlage (ein Code gehört bei der Anlage fest zu Raum und
   Person), beim Konto die Mitgliedschaft im Raum (aktiviertAm, ersatzweise eingeladenAm; Person und Betrieb müssen passen,
   Status „aktiv“) — UND seit wann sein zweiter Faktor eingerichtet ist (zweifaktorStand.aktiviertMs). Beides mindestens
   30 Tage vor der Vergabe. Ein altes Zweitkonto, frisch an die Scheinperson gebunden, oder ein frisch per Faktorcode
   eingerichteter Faktor genügt damit nicht — weder bei der Vergabe noch bei der Nutzung.

   GERÄT (Nacharbeit 2, Befund 3): Jede Einrichtung des zweiten Faktors erzeugt ein eigenes Zufallsgeheimnis. Ob zwei
   Faktoren auf demselben Handy liegen, ist technisch NICHT unterscheidbar; ein Vergleich der Geheimnisse griffe nie und ist
   entfallen. Getrennt werden Zugänge (Code bzw. Konto), nicht Geräte.

   WIDERRUFBUCH: <CENTRIC_ZUSTAND>/lohnfreigabe-widerruf.json — Prüfwerte entzogener Einzelrechte und zurückgenommener
   Einführungen, dazu eine zufällige GENERATION und der Zeitpunkt ihrer Anlage. Der Zustand wird nie zurückgesichert: Nach
   dem Zurückspielen des Datenbestands lebt ein danach entzogenes Recht nicht wieder auf. HOSTVERLUST (Befund 4): Fehlt das
   Buch, legt der Server ein neues mit NEUER Generation an. Jedes Einzelrecht trägt die Generation, unter der es vergeben
   wurde — Rechte aus einer anderen (verlorenen) Generation wirken nicht (fail-closed), bis die Leitung sie neu vergibt
   (neue Karenz). Begründung Generationsmarker statt Bestandsprüfung: Der Bestand liegt in vielen Räumen; ein Marker am
   Recht entscheidet ohne Durchsuchen aller Räume und kann nicht durch ein späteres Zurückspielen umgangen werden. Eine
   Einführung bleibt bei Hostverlust wirksam (strenger, nicht schwächer); ihre Wiederherstellung per Quittung verlangt dann
   die ausdrückliche Bestätigung des Betreibers (lohn-standard.mjs). Ist das Buch nicht lesbar: kein Einzelrecht wirkt.
   ========================================================================== */
import { createHmac, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, rename, chmod } from "node:fs/promises";
import path from "node:path";
import { zustandsVerzeichnis } from "./schluesselepoche.mjs";
import { kontoLesenStreng, alleKontenStreng } from "./konten.mjs";
import { accountLesenPerId, mitgliedschaftLesen, mitgliedschaftenDesRaums } from "./accounts.mjs";
import { kontoFaktorId } from "./kontofaktor.mjs";
import { rollenZweifaktorId } from "./betreiber-zweifaktor.mjs";
import { zweifaktorStand } from "./zweifaktor.mjs";
import { widerrufeSetzen, widerrufPruefwert, MINDESTALTER_TAGE } from "./lohnfreigabe-person.mjs";
import { servermitteilung } from "./mitteilungen.mjs";
import { codeBindung } from "./erstbefuellung.mjs";
import { bindungEntwertet } from "./betriebsfolge.mjs";
import { bestandLesenStreng } from "./bestand.mjs";

/** Wie arbeitssitzung.mjs HERKUNFT_KONTO (dort mit schweren Abhängigkeiten; hier nur der Wert). */
const HERKUNFT_KONTO = "account";
const TAG_MS = 86400000;

const pfeffer = () => process.env.CENTRIC_PFEFFER || "";

/** Der Zugang einer Sitzung: { art: "konto"|"code", roh } oder null. @param {any} s */
export function zugangVon(s) {
  if (!s || typeof s !== "object") return null;
  const h = s.herkunft;
  if (h && typeof h === "object" && h.art === HERKUNFT_KONTO && typeof h.accountId === "string" && h.accountId) return { art: "konto", roh: h.accountId };
  if (typeof s.konto === "string" && s.konto) return { art: "code", roh: s.konto };
  return null;
}
/** Gekürzte HMAC-Kennung eines Zugangs („z1:<32 hex>“), ohne Pfeffer null. @param {{art: string, roh: string}|null} z */
export function zugangKennung(z) {
  if (!z || !pfeffer()) return null;
  return `z1:${createHmac("sha256", pfeffer()).update(`lohnfreigabe-zugang:${z.art}:${z.roh}`).digest("hex").slice(0, 32)}`;
}
const faktorIdVon = (z) => (z.art === "konto" ? kontoFaktorId(z.roh) : rollenZweifaktorId(z.roh));
const zeit = (x) => (typeof x === "string" && Number.isFinite(Date.parse(x)) ? Date.parse(x) : null);

const spaetereZeit = (a, b) => { const x = zeit(a), y = zeit(b); return x === null || y === null ? null : Math.max(x, y); };

/* W245: Zu welchem Betrieb ein Code gehört, entscheidet dieselbe Regel wie bei der Anmeldung (erstbefuellung.mjs,
   codeBindung) — vorher galt ein Code ohne Kennung für jeden Betrieb, und ein entwerteter Code zählte weiter.
   Betreibercodes gehören keinem Betrieb. Ohne Bestand oder bei Lesefehler (wirft): nein. */
async function codeGehoertZumBetrieb(store, k, wo) {
  if (k.rolle === "betreiber") return false;
  const g = await bestandLesenStreng(store, wo.raum);
  const liste = g && g.bestand && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : [];
  if (!liste.length) return false;
  const b = codeBindung(g.bestand, k);
  if (!b.ok) return false;
  if (wo.mandantId === undefined || wo.mandantId === null) return liste.length === 1;
  return b.mandantId !== null && String(b.mandantId) === String(wo.mandantId);
}

/* Wie arbeitssitzung.mjs und betriebsauswahl.mjs (W225): Betrieb nach dem Entstehen der Mitgliedschaft entfernt, auch
   wieder eingefügt — sie zählt nicht. Ohne Bestand oder bei Lesefehler (wirft): nein. */
async function mitgliedschaftGiltNoch(store, mg, raum) {
  const g = await bestandLesenStreng(store, raum);
  return !!(g && g.bestand) && !bindungEntwertet(g.bestand, mg.mandantId, mg.eingeladenAm);
}

/**
 * Seit wann ist der Zugang an Betrieb und Person gebunden (ms), und seit wann ist sein zweiter Faktor eingerichtet (ms)?
 * Passt der Zugang nicht zu Raum, Betrieb und Person, ist er gesperrt oder unlesbar: null. Kein aktiver Faktor: faktorMs null.
 * @param {any} store @param {{art: string, roh: string}|null} z @param {{raum: string, person: any, mandantId?: any}} wo
 * @returns {Promise<{gebundenMs: number|null, faktorMs: number|null}>}
 */
export async function zugangPruefen(store, z, wo) {
  const leer = { gebundenMs: null, faktorMs: null };
  if (!z || !wo || typeof wo.raum !== "string" || wo.person === null || wo.person === undefined) return leer;
  try {
    let gebundenMs = null;
    if (z.art === "code") {
      const k = await kontoLesenStreng(store, z.roh);
      if (k && k.bestand === wo.raum && String(k.person) === String(wo.person) && k.gesperrt !== true
        && k.demo !== true && k.rolle !== "betreiber" && !(k.selbstAngelegt === true && k.rolle !== "leitung")
        && await codeGehoertZumBetrieb(store, k, wo))
        /* Von Hand gebunden (/einrichten/bindung, gebundenDurch): an diesen Betrieb erst seit dann. Die stille Ergänzung
           der Kennung beim Anmelden (Ein-Betrieb-Raum, ohne gebundenDurch) ändert das Alter nicht. */
        gebundenMs = Object.hasOwn(k, "gebundenDurch") ? spaetereZeit(k.angelegt, k.gebunden) : zeit(k.angelegt);
    } else {
      const a = await accountLesenPerId(store, z.roh);
      const mg = a && a.status === "aktiv" && a.demo !== true ? await mitgliedschaftLesen(store, z.roh, wo.raum) : null;
      if (mg && mg.status === "aktiv" && mg.demo !== true && mg.rolle !== "betreiber" && String(mg.person) === String(wo.person)
        && (wo.mandantId === undefined || wo.mandantId === null || String(mg.mandantId) === String(wo.mandantId))
        && await mitgliedschaftGiltNoch(store, mg, wo.raum))
        gebundenMs = mg.aktiviertAm !== undefined && mg.aktiviertAm !== null && mg.aktiviertAm !== ""
          ? zeit(mg.aktiviertAm) : zeit(mg.eingeladenAm);
    }
    const st = await zweifaktorStand(store, faktorIdVon(z));
    const faktorMs = st.aktiv === true && st.ruecksprungSperre !== true && Number.isFinite(st.aktiviertMs) ? st.aktiviertMs : null;
    return { gebundenMs, faktorMs };
  } catch { return leer; }
}

/** Erfüllt der Zugang das Mindestalter zur Grenze (Bindung und Faktor spätestens dort)? */
export const zugangAltGenug = (info, grenzeMs) => !!info && info.gebundenMs !== null && info.faktorMs !== null
  && info.gebundenMs <= grenzeMs && info.faktorMs <= grenzeMs;

/**
 * Bei der Vergabe: Hat die Person schon einen persönlichen Zugang (Code oder Konto) mit eingerichtetem Faktor, beides seit
 * mindestens 30 Tagen an Betrieb und Person? Lesefehler: nein (fail-closed).
 * @param {any} store @param {{raum: string, person: any, mandantId?: any}} wo @param {number} jetztMs
 */
export async function personHatAltenZugang(store, wo, jetztMs) {
  const grenze = jetztMs - MINDESTALTER_TAGE * TAG_MS;
  try {
    const zugaenge = [];
    /* W78 F4 (Opus 3a): ein Platzhaltercode (Selbststart, nicht Leitung — zugangsinventur.mjs platzhalterZugang) ist nicht
       personengebunden und zählt nie als persönlicher Zugang. */
    for (const [schluessel, k] of Object.entries(await alleKontenStreng(store)))
      if (k && k.bestand === wo.raum && String(k.person) === String(wo.person)
        && k.demo !== true && k.rolle !== "betreiber" && !(k.selbstAngelegt === true && k.rolle !== "leitung"))
        zugaenge.push({ art: "code", roh: schluessel });
    for (const mg of await mitgliedschaftenDesRaums(store, wo.raum, { nurAktive: true }))
      if (String(mg.person) === String(wo.person)) zugaenge.push({ art: "konto", roh: mg.accountId });
    for (const z of zugaenge) if (zugangAltGenug(await zugangPruefen(store, z, wo), grenze)) return true;
    return false;
  } catch { return false; }
}

/**
 * Variante C (Vier-Augen-Prinzip): Besteht für die Person ein tatsächlich verfügbarer persönlicher Zugang (Code oder Konto) — gebunden an
 * Betrieb und Person, nicht gesperrt, kein Demo-/Platzhalterzugang? Ohne Altersgrenze. Lesefehler: nein (fail-closed).
 * @param {any} store @param {{raum: string, person: any, mandantId?: any}} wo
 */
export async function personHatZugang(store, wo) {
  try {
    const zugaenge = [];
    for (const [schluessel, k] of Object.entries(await alleKontenStreng(store)))
      if (k && k.bestand === wo.raum && String(k.person) === String(wo.person)
        && k.demo !== true && k.rolle !== "betreiber" && !(k.selbstAngelegt === true && k.rolle !== "leitung"))
        zugaenge.push({ art: "code", roh: schluessel });
    for (const mg of await mitgliedschaftenDesRaums(store, wo.raum, { nurAktive: true }))
      if (String(mg.person) === String(wo.person)) zugaenge.push({ art: "konto", roh: mg.accountId });
    for (const z of zugaenge) if ((await zugangPruefen(store, z, wo)).gebundenMs !== null) return true;
    return false;
  } catch { return false; }
}

/* --------------------------- Widerrufbuch (Zustand) --------------------------- */
const BUCH = "lohnfreigabe-widerruf.json";
let buch = /** @type {Set<string>|null} */ (null);
let generation = /** @type {string|null} */ (null);
let angelegt = /** @type {string|null} */ (null);
let buchFehler = false;
export { widerrufPruefwert };
const veroeffentlichen = () => widerrufeSetzen(buchFehler ? null : buch, buchFehler ? null : generation);
const zielPfad = () => path.join(zustandsVerzeichnis(), BUCH);

async function buchSchreiben(eintraege) {
  const dir = zustandsVerzeichnis();
  await mkdir(dir, { recursive: true });
  const ziel = zielPfad();
  const tmp = `${ziel}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tmp, JSON.stringify({ fassung: 2, generation, angelegt, eintraege: [...eintraege] }), { mode: 0o600 });
  await chmod(tmp, 0o600).catch(() => {});
  await rename(tmp, ziel);
}

/** Das Buch aus dem Zustand lesen (einmal je Prozess). Fehlt die Datei: neues Buch mit neuer Generation (Hostverlust). */
export async function widerrufbuchLaden() {
  if (buch) return buch;
  try {
    const roh = JSON.parse(await readFile(zielPfad(), "utf8"));
    if (!roh || typeof roh !== "object" || Array.isArray(roh) || !Array.isArray(roh.eintraege)
      || !roh.eintraege.every((x) => typeof x === "string"))
      throw new Error("Widerrufbuch beschädigt");
    const altFassung = roh.fassung === undefined || roh.fassung === 1;
    const fassungOk = roh.fassung === 2 || altFassung;
    const genGueltig = typeof roh.generation === "string" && /^g-[0-9a-f]{16}$/.test(roh.generation);
    if (!fassungOk || (!genGueltig && !(altFassung && roh.generation === undefined)))
      throw new Error("Widerrufbuch beschädigt");
    const geleseneEintraege = new Set(roh.eintraege);
    const geleseneGeneration = genGueltig ? roh.generation : null;
    const gelesenAngelegt = typeof roh.angelegt === "string" ? roh.angelegt : null;
    buch = geleseneEintraege;
    generation = geleseneGeneration;
    angelegt = gelesenAngelegt;
    buchFehler = false;
    if (!generation) {   // Echte Fassung 1 (ohne Generation): eine anlegen, Einträge bleiben
      generation = `g-${randomBytes(8).toString("hex")}`; angelegt = new Date().toISOString();
      await buchSchreiben(buch);
    }
  } catch (e) {
    if (e && /** @type {any} */ (e).code === "ENOENT") {
      buch = new Set(); generation = `g-${randomBytes(8).toString("hex")}`; angelegt = new Date().toISOString();
      try { await buchSchreiben(buch); buchFehler = false; } catch { buchFehler = true; }
    } else { buch = new Set(); buchFehler = true; }
  }
  veroeffentlichen();
  return buch;
}
/** Generation und Anlage des Buchs (nach widerrufbuchLaden; bei Lesefehler null). */
export const buchStand = () => (buchFehler ? null : { generation, angelegt });
/** Nur für Prüfungen: das Buch im Speicher vergessen (wie ein Neustart). */
export function widerrufbuchVergessen() { buch = null; generation = null; angelegt = null; buchFehler = false; widerrufeSetzen(null, null); }

/** Einen Eintrag ins Buch schreiben (atomar, Rechte 600). Wirft, wenn der Zustand nicht schreibbar ist. @param {string} wert */
export async function widerrufEintragen(wert) {
  await widerrufbuchLaden();
  if (buchFehler) throw new Error("Widerrufbuch nicht lesbar");
  const neu = new Set(buch); neu.add(wert);
  await buchSchreiben(neu);
  buch = neu;
  veroeffentlichen();
}
/** Steht der Wert im Buch? Fail-closed: nicht geladen (null) oder Lesefehler gilt als widerrufen. @param {string} wert */
export const widerrufen = (wert) => buchFehler || buch === null || buch.has(wert);

/* --------------------------- Meldungen (W52-Review d) --------------------------- */
/**
 * Vergabe oder Entzug: eine Mitteilung nur in der App an jede aktive Leitung des Betriebs und an die betroffene Person
 * (Art lohnfreigabeRecht, nicht in ZUSTELLARTEN — keine Mail, kein Push). @param {any} m @param {any} ereignis @param {string} heute
 */
export function rechtMeldungen(m, ereignis, heute) {
  const aktiv = (p) => p && typeof p === "object" && !p.anonym && !(typeof p.austritt === "string" && p.austritt && p.austritt.slice(0, 10) < heute);
  const ziele = (Array.isArray(m.personen) ? m.personen : []).filter((p) => aktiv(p) && (p.rolle === "leitung" || String(p.id) === ereignis.person));
  /* W59: „wartet auf Betreiberfreigabe“ bei genau einer Leitung; Freigabe und Ablehnung durch den Betreiber. */
  const text = ereignis.aktion === "erteilt" && ereignis.betreiberFreigabe === "ausstehend"
    ? `Das Recht zur Lohnfreigabe wurde der Person ${ereignis.person} erteilt und wartet auf Betreiberfreigabe (Betrieb mit einer Leitung; wirksam 14 Tage nach der Freigabe). Wenn das nicht abgesprochen war, bitte sofort klären.`
    : ereignis.aktion === "erteilt"
      ? `Das Recht zur Lohnfreigabe wurde der Person ${ereignis.person} erteilt (wirksam nach 14 Tagen). Wenn das nicht abgesprochen war, bitte sofort klären.`
      : ereignis.aktion === "betreiberfreigabe"
        ? `Der Betreiber hat das Recht zur Lohnfreigabe der Person ${ereignis.person} freigegeben (wirksam nach 14 Tagen).`
        : ereignis.aktion === "betreiberablehnung"
          ? `Der Betreiber hat das Recht zur Lohnfreigabe der Person ${ereignis.person} nicht freigegeben; es ist entfallen.`
          : ereignis.aktion === "verfallen"   // W62: 30 Tage ohne Betreiberfreigabe (lohnfreigabe-verfall.mjs)
            ? `Die Vergabe des Rechts zur Lohnfreigabe an die Person ${ereignis.person} hat 30 Tage auf die Betreiberfreigabe gewartet und ist verfallen. Wenn das Recht weiter nötig ist, bitte neu vergeben.`
          : `Das Recht zur Lohnfreigabe der Person ${ereignis.person} wurde entzogen.`;
  const marke = String(ereignis.am).replace(/[^0-9]/g, "");
  return ziele.map((p) => servermitteilung({ id: `n-lohnrecht-${ereignis.aktion}-${ereignis.person}-${String(p.id)}-${marke}`, personId: p.id,
    art: "lohnfreigabeRecht", titel: "Recht zur Lohnfreigabe geändert", text, ziel: "betrieb", quelle: undefined }));
}
