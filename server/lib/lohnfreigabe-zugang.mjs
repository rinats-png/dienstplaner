/* ==========================================================================
   LOHNFREIGABE: ZUGANG, FAKTOR UND WIDERRUFBUCH (S7, W52-Review „Scheinperson“, „Rücksicherung“)

   Die Personenkennung allein trennt zwei Menschen nicht: Die Leitung kann eine Person der Planung anlegen, sie
   einladen, den Code selbst einlösen und den zweiten Faktor auf ihr eigenes Gerät legen. Die Personalnummer ist kein
   Identitätsmerkmal (leer, oder per PUT geändert). Deshalb hält die Freigabe zusätzlich den ZUGANG fest — den
   persönlichen Zugangscode (Speicherschlüssel des Codes) oder das Konto (accountId) der Sitzung —, nur als gekürzte
   HMAC-Kennung („z1:…“, mit CENTRIC_PFEFFER; ohne Pfeffer keine Kennung, dann keine Freigabe mit Einzelrecht).

   - zugangVon(s):          Code (s.konto) oder Konto (s.herkunft.accountId) der Sitzung, sonst null.
   - zugangPruefen:         Alter des Zugangs (Code: angelegt, Konto: erstellt) und ob sein zweiter Faktor aktiv ist.
   - faktorGleich:          Haben zwei Zugänge dasselbe TOTP-Geheimnis? Entschlüsselt nur hier, verglichen in konstanter
                            Zeit; das Geheimnis verlässt die Funktion nie. Nicht entschlüsselbar: null (Aufrufer: nein).
   - zugangMerken/-Lesen:   Kennung → Zugang in der Ablage (Schlüssel „lohnfreigabe-zugang:<kennung>“), damit die
                            Bestätigung den Faktor der freigebenden Person findet — nie im Bestand, nie in einer Antwort.
   - Widerrufbuch:          <CENTRIC_ZUSTAND>/lohnfreigabe-widerruf.json — Prüfwerte entzogener Einzelrechte (Betrieb,
                            Person, Zeitpunkt der Vergabe) und zurückgenommener Einführungen. Der Zustand wird nie
                            zurückgesichert: Spielt der Betreiber den ganzen Datenbestand auf einen älteren Stand zurück,
                            lebt ein danach entzogenes Recht (oder eine zurückgenommene Einführung) nicht wieder auf.
                            Gezielt statt pauschal: Rechte, die nie entzogen wurden, gelten weiter; ein entzogenes kann die
                            Leitung neu vergeben (neuer Zeitpunkt, neue Karenz). Ist das Buch nicht lesbar, gilt kein
                            Einzelrecht (fail-closed).
   ========================================================================== */
import { createHash, createHmac, timingSafeEqual, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, rename, chmod } from "node:fs/promises";
import path from "node:path";
import { zustandsVerzeichnis } from "./schluesselepoche.mjs";
import { kontoLesenStreng } from "./konten.mjs";
import { accountLesenPerId } from "./accounts.mjs";
import { kontoFaktorId } from "./kontofaktor.mjs";
import { rollenZweifaktorId } from "./betreiber-zweifaktor.mjs";
import { zweifaktorStand, entschluesseln } from "./zweifaktor.mjs";
import { widerrufeSetzen, widerrufPruefwert } from "./lohnfreigabe-person.mjs";
import { servermitteilung } from "./mitteilungen.mjs";

/** Wie arbeitssitzung.mjs HERKUNFT_KONTO (dort mit schweren Abhängigkeiten; hier nur der Wert). */
const HERKUNFT_KONTO = "account";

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

/**
 * Seit wann besteht der Zugang (ms), und ist sein zweiter Faktor aktiv? Lesefehler oder Unbekanntes: erstelltMs null.
 * @param {any} store @param {{art: string, roh: string}|null} z
 * @returns {Promise<{erstelltMs: number|null, faktorAktiv: boolean}>}
 */
export async function zugangPruefen(store, z) {
  if (!z) return { erstelltMs: null, faktorAktiv: false };
  try {
    const eintrag = z.art === "konto" ? await accountLesenPerId(store, z.roh) : await kontoLesenStreng(store, z.roh);
    const zeit = eintrag ? Date.parse(z.art === "konto" ? eintrag.erstellt : eintrag.angelegt) : NaN;
    const gesperrt = !eintrag || eintrag.gesperrt === true || (z.art === "konto" && eintrag.status && eintrag.status !== "aktiv");
    const st = await zweifaktorStand(store, faktorIdVon(z));
    return { erstelltMs: !gesperrt && Number.isFinite(zeit) ? zeit : null, faktorAktiv: st.aktiv === true && st.ruecksprungSperre !== true };
  } catch { return { erstelltMs: null, faktorAktiv: false }; }
}

/** Das entschlüsselte Geheimnis (nur innerhalb dieser Datei). */
async function geheimnis(store, z) {
  const id = faktorIdVon(z);
  const e = await store.get(`zweifaktor:${id}`, { type: "json" });
  if (!e || e.stand !== "aktiv" || !e.geheimnis) return null;
  return entschluesseln(e.geheimnis, id);
}
/**
 * Tragen zwei Zugänge dasselbe TOTP-Geheimnis (dasselbe Gerät, derselbe Eintrag)? true/false; nicht prüfbar: null.
 * @param {any} store @param {{art: string, roh: string}|null} a @param {{art: string, roh: string}|null} b
 */
export async function faktorGleich(store, a, b) {
  if (!a || !b) return null;
  try {
    const [x, y] = [await geheimnis(store, a), await geheimnis(store, b)];
    if (!x || !y) return null;
    const hx = createHash("sha256").update(x).digest(), hy = createHash("sha256").update(y).digest();
    return timingSafeEqual(hx, hy);
  } catch { return null; }
}

const ZUGANG_SCHLUESSEL = (kennung) => `lohnfreigabe-zugang:${kennung}`;
/** @param {any} store @param {string} kennung @param {{art: string, roh: string}} z */
export async function zugangMerken(store, kennung, z) { await store.setJSON(ZUGANG_SCHLUESSEL(kennung), { art: z.art, roh: z.roh }); }
/** @param {any} store @param {any} kennung @returns {Promise<{art: string, roh: string}|null>} */
export async function zugangLesen(store, kennung) {
  if (typeof kennung !== "string" || !/^z1:[0-9a-f]{32}$/.test(kennung)) return null;
  const z = await store.get(ZUGANG_SCHLUESSEL(kennung), { type: "json" }).catch(() => null);
  return z && (z.art === "konto" || z.art === "code") && typeof z.roh === "string" && zugangKennung(z) === kennung ? z : null;
}

/* --------------------------- Widerrufbuch (Zustand) --------------------------- */
const BUCH = "lohnfreigabe-widerruf.json";
let buch = /** @type {Set<string>|null} */ (null);
let buchFehler = false;
export { widerrufPruefwert };
const veroeffentlichen = () => widerrufeSetzen(buchFehler ? null : buch);

/** Das Buch aus dem Zustand lesen (einmal je Prozess; danach aus dem Speicher). Fehlt die Datei: leer. */
export async function widerrufbuchLaden() {
  if (buch) return buch;
  try {
    const roh = JSON.parse(await readFile(path.join(zustandsVerzeichnis(), BUCH), "utf8"));
    buch = new Set(Array.isArray(roh && roh.eintraege) ? roh.eintraege.filter((x) => typeof x === "string") : []);
    buchFehler = false;
  } catch (e) {
    buchFehler = !(e && /** @type {any} */ (e).code === "ENOENT");
    buch = new Set();
  }
  veroeffentlichen();
  return buch;
}
/** Nur für Prüfungen: das Buch im Speicher vergessen (wie ein Neustart). */
export function widerrufbuchVergessen() { buch = null; buchFehler = false; widerrufeSetzen(new Set()); }

/** Einen Eintrag ins Buch schreiben (atomar, Rechte 600). Wirft, wenn der Zustand nicht schreibbar ist. @param {string} wert */
export async function widerrufEintragen(wert) {
  await widerrufbuchLaden();
  if (buchFehler) throw new Error("Widerrufbuch nicht lesbar");
  const neu = new Set(buch); neu.add(wert);
  const dir = zustandsVerzeichnis();
  await mkdir(dir, { recursive: true });
  const ziel = path.join(dir, BUCH);
  const tmp = `${ziel}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tmp, JSON.stringify({ fassung: 1, eintraege: [...neu] }), { mode: 0o600 });
  await chmod(tmp, 0o600).catch(() => {});
  await rename(tmp, ziel);
  buch = neu;
  veroeffentlichen();
}
/** Steht der Wert im Buch? (vorher widerrufbuchLaden) @param {string} wert */
export const widerrufen = (wert) => buchFehler || !!(buch && buch.has(wert));

/* --------------------------- Meldungen (W52-Review d) --------------------------- */
/**
 * Vergabe oder Entzug: eine Mitteilung nur in der App an jede aktive Leitung des Betriebs und an die betroffene Person
 * (Art lohnfreigabeRecht, nicht in ZUSTELLARTEN — keine Mail, kein Push). @param {any} m @param {any} ereignis @param {string} heute
 */
export function rechtMeldungen(m, ereignis, heute) {
  const aktiv = (p) => p && typeof p === "object" && !p.anonym && !(typeof p.austritt === "string" && p.austritt && p.austritt.slice(0, 10) < heute);
  const ziele = (Array.isArray(m.personen) ? m.personen : []).filter((p) => aktiv(p) && (p.rolle === "leitung" || String(p.id) === ereignis.person));
  const text = ereignis.aktion === "erteilt"
    ? `Das Recht zur Lohnfreigabe wurde der Person ${ereignis.person} erteilt (wirksam nach 14 Tagen). Wenn das nicht abgesprochen war, bitte sofort klären.`
    : `Das Recht zur Lohnfreigabe der Person ${ereignis.person} wurde entzogen.`;
  const marke = String(ereignis.am).replace(/[^0-9]/g, "");
  return ziele.map((p) => servermitteilung({ id: `n-lohnrecht-${ereignis.aktion}-${ereignis.person}-${String(p.id)}-${marke}`, personId: p.id,
    art: "lohnfreigabeRecht", titel: "Recht zur Lohnfreigabe geändert", text, ziel: "betrieb", quelle: undefined }));
}
