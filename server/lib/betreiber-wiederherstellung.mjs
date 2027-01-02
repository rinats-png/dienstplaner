/* ==========================================================================
   § 20 WR-4 — ZWEITFREIGABE BETREIBER-WIEDERHERSTELLUNG

   Strikt fail-closed und strikt GETRENNT von der Kunden-E7-W-Vertretung
   (kein Import von kontowiederherstellung-vertretung.mjs / VERTRETUNG_ROLLE).

   Kryptografische und Zustands-Prinzipien analog kontowiederherstellung.mjs:
   - Schalter `CENTRIC_BETREIBER_WR4_FREIGABE`: Default AUS (nur exakt "1" an).
   - Vertrauenspersonen-Register: Default LEER — niemals wird eine Person
     erfunden, geseedet oder vorab freigeschaltet!
   - Vier-Augen-Prinzip:
       Träger (Betreiber) ≠ benannte Vertrauensperson
       (verschiedene `personId`, verschiedene `zugangKennung`, verschiedene `faktorId`).
   - 0 Mastercodes, 0 E-Mail-only Reset! Zulässige Verifikationsarten:
       "persoenlich", "rueckruf", "hardware_token" (nie "email"/"mail"/"sms").
   - Einmal-Token: 256 bit Zufall, gespeichert ausschließlich als SHA-256-Hash,
     gebunden an (fallId, traegerId, faktorKennung), geprüft per timingSafeEqual.
   - Harte Fristen:
       WR4_ANTRAG_FRIST_MS = 24 h ab Eröffnung
       WR4_TOKEN_FRIST_MS  = 15 min ab Freigabe (nie über 24 h hinaus)
       WR4_UHR_TOLERANZ_MS = 5 s (Rücksprung > 5 s → fail-closed "abgelaufen")
   - Bindung an `faktorEpoche` (Schutz gegen zurückgespielte Sicherungen).
   - Widerrufsmechanismus für Vertrauensperson (entzieht sofort auch offene /
     freigegebene Fälle!) UND für einzelne offene Wiederherstellungsfälle.
   - Externes Append-Only-Vorgangsbuch (HMAC-verkettet) unter CENTRIC_ZUSTAND:
       `<CENTRIC_ZUSTAND>/betreiber-wiederherstellungen.jsonl`
     Verhindert Replay auch nach Rücksicherung einer älteren Ablage!
   ========================================================================== */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, open, readFile } from "node:fs/promises";
import path from "node:path";
import { ablageSchluessel, altHash } from "./codes.mjs";
import { EpochenFehler, zustandsVerzeichnis } from "./schluesselepoche.mjs";
import { vorgang } from "./schreibhalt.mjs";
import { faktorEpoche, WIEDERHERSTELLUNG_ALPHABET } from "./zweifaktor.mjs";

/** Externes Append-Only-Vorgangsbuch unter CENTRIC_ZUSTAND. */
export const WR4_VORGANGSBUCH = "betreiber-wiederherstellungen.jsonl";
/** Harte Antragsfrist ab Eröffnung: 24 Stunden. */
export const WR4_ANTRAG_FRIST_MS = 24 * 60 * 60 * 1000;
/** Harte Token-Frist ab Zweitfreigabe: 15 Minuten (nie über 24 h ab Eröffnung). */
export const WR4_TOKEN_FRIST_MS = 15 * 60 * 1000;
/** Maximale Toleranz gegen rückwärts laufende Uhr: 5 Sekunden. */
export const WR4_UHR_TOLERANZ_MS = 5 * 1000;
/** Einzige zulässige Verifikationsverfahren — KEIN E-Mail-only, KEIN SMS, KEIN Mastercode! */
export const WR4_VERFAHREN = Object.freeze(["persoenlich", "rueckruf", "hardware_token"]);
/** Explizit verbotene Verfahren / Reset-Wege. */
export const WR4_VERBOTENE_VERFAHREN = Object.freeze(["email", "mail", "e-mail", "sms", "mastercode", "bypass"]);
/** Muster für Aktenzeichen / Verifikationsreferenzen (keine Klartext-Geheimnisse). */
export const WR4_AKTENZEICHEN_MUSTER = /^[A-Za-z0-9._/-]{1,40}$/;

const FALL_LAENGE = 16;
export const WR4_FALL_MUSTER = new RegExp(`^W-[${WIEDERHERSTELLUNG_ALPHABET}]{${FALL_LAENGE}}$`);
const VP_ID_MUSTER = /^vp-[0-9a-f]{16}$/;
const REGISTER_KEY = "betreiber-wr4:register";
const FALL_KEY = (fallId) => `betreiber-wr4:fall:${fallId}`;
const TRAEGER_KEY = (traegerId) => `betreiber-wr4:traeger:${traegerId}`;
const LAUFEND = Object.freeze(["offen", "freigegeben"]);
const ENDZUSTAENDE = Object.freeze(["eingeloest", "widerrufen", "abgelaufen"]);
/** Buch-Ereignisse, die einen WR-4-Fall endgültig beenden (geteilt mit Status- & CLI-Prüfung). */
export const WR4_END_EREIGNISSE = Object.freeze([
  "fall-eingeloest-beginn",
  "fall-eingeloest",
  "fall-widerrufen",
  "fall-abgelaufen",
]);
/** Buch-Ereignisse, die eine erneute Freigabe eines WR-4-Falls sperren. */
export const WR4_FREIGABE_SPERR_EREIGNISSE = Object.freeze([
  "fall-freigegeben",
  ...WR4_END_EREIGNISSE,
]);

/** Schalter für WR-4 Betreiber-Wiederherstellung. Vorgabe AUS (streng fail-closed). */
export function wr4SchalterAn(env = process.env) {
  return String((env && env.CENTRIC_BETREIBER_WR4_FREIGABE) || "").trim() === "1";
}

const gleichFest = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
};

const hashBytesGleich = (aHex, bHex) => {
  if (typeof aHex !== "string" || typeof bHex !== "string" || aHex.length !== 64 || bHex.length !== 64) return false;
  try {
    return timingSafeEqual(Buffer.from(aHex, "hex"), Buffer.from(bHex, "hex"));
  } catch {
    return false;
  }
};

const sha256Hex = (s) => createHash("sha256").update(String(s)).digest("hex");
const istHex64 = (s) => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);
const personNorm = (w) => String(w ?? "").trim().toLowerCase();

/** Eine neue WR-4-Fallkennung: 80 bit Zufall aus WIEDERHERSTELLUNG_ALPHABET. */
export function wr4FallKennungNeu() {
  const b = randomBytes(FALL_LAENGE);
  let s = "";
  for (const x of b) s += WIEDERHERSTELLUNG_ALPHABET[x & 31];
  return `W-${s}`;
}

/** Normiert eine WR-4-Fallkennung; ungültig → null. */
export function wr4FallKennungLesen(text) {
  const s = String(text ?? "").trim().toUpperCase();
  return WR4_FALL_MUSTER.test(s) ? s : null;
}

/** Einmal-Token: 256 bit Zufall, base64url. Gespeichert wird nur der SHA-256-Hash. */
export const wr4TokenNeu = () => randomBytes(32).toString("base64url");

/** SHA-256-Hash eines WR-4-Tokens, gebunden an Fall, Träger und Faktorzustand. */
export const wr4TokenHash = (fallId, traegerId, faktorKennung, token) =>
  createHash("sha256")
    .update(`wr4-token|${String(fallId)}|${String(traegerId)}|${String(faktorKennung)}|${String(token)}`)
    .digest("hex");

const steuerzeichenEntfernen = (text) => {
  let aus = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    aus += code <= 31 || code === 127 ? " " : text[i];
  }
  return aus;
};

const textKurz = (w, max = 120) => {
  if (w === null || w === undefined) return "";
  const s = steuerzeichenEntfernen(String(w)).replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max) : s;
};

/* --------------------------------------------------------------------------
   Prozessinterne Serialisierung (Register, Fälle & externes Vorgangsbuch)
   Eine gemeinsame Kette verhindert In-Process-TOCTOU-Races und Deadlocks.
   -------------------------------------------------------------------------- */

/** @type {Promise<any>} */
let wr4Kette = Promise.resolve();
/** @template T @param {() => Promise<T>} arbeit @returns {Promise<T>} */
function unterWr4Sperre(arbeit) {
  return vorgang(() => {
    const lauf = wr4Kette.then(arbeit, arbeit);
    wr4Kette = lauf.then(() => undefined, () => undefined);
    return lauf;
  });
}

/* --------------------------------------------------------------------------
   Externes Append-Only-Vorgangsbuch unter CENTRIC_ZUSTAND (HMAC-verkettet)
   -------------------------------------------------------------------------- */

const pfefferGesetzt = () =>
  typeof process.env.CENTRIC_PFEFFER === "string" && process.env.CENTRIC_PFEFFER.trim().length > 0;

const buchSchluessel = () => {
  if (!pfefferGesetzt()) throw new Error("CENTRIC_PFEFFER fehlt");
  return createHash("sha256").update(`centric-wr4-wiederherstellung-v1:${process.env.CENTRIC_PFEFFER}`).digest();
};

const registerSchluessel = () => {
  if (!pfefferGesetzt()) throw new Error("CENTRIC_PFEFFER fehlt");
  return createHash("sha256").update(`centric-wr4-register-v1:${process.env.CENTRIC_PFEFFER}`).digest();
};

/** Domänengetrennter 256-Bit-HMAC für Registerkennungen (nie ungesalzenes oder gekürztes SHA-256). */
export const wr4RegisterHash = (bereich, wert) =>
  createHmac("sha256", registerSchluessel()).update(`${bereich}:${String(wert ?? "")}`).digest("hex");

const buchSiegel = (rest) =>
  createHmac("sha256", buchSchluessel()).update(JSON.stringify(rest)).digest("hex");

const epochenFehlerGrund = (e) =>
  textKurz(e && e.message, 120) || "Zustandsverzeichnis ist ungültig.";

async function buchVerzeichnis(verz) {
  return verz || zustandsVerzeichnis();
}

async function wr4BuchLesenIntern({ verz = undefined } = {}) {
  if (!pfefferGesetzt()) {
    return { ok: false, grund: "CENTRIC_PFEFFER fehlt — WR-4-Vorgangsbuch ist nicht prüfbar." };
  }
  let roh;
  try {
    const d = await buchVerzeichnis(verz);
    roh = await readFile(path.join(d, WR4_VORGANGSBUCH), "utf8");
  } catch (e) {
    if (e instanceof EpochenFehler) return { ok: false, grund: epochenFehlerGrund(e) };
    if (/** @type {any} */ (e).code === "ENOENT") return { ok: true, eintraege: [] };
    return { ok: false, grund: "WR-4-Vorgangsbuch ist nicht lesbar." };
  }
  const eintraege = [];
  let vor = "";
  let erwarteteNr = 1;
  for (const zeile of roh.split("\n")) {
    if (!zeile.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(zeile);
    } catch {
      return { ok: false, grund: "WR-4-Vorgangsbuch ist beschädigt." };
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      return { ok: false, grund: "WR-4-Vorgangsbuch enthält einen ungültigen Eintrag." };
    }
    const { hmac, ...rest } = obj;
    if (rest.v !== 1 || rest.nr !== erwarteteNr || rest.vor !== vor || !gleichFest(hmac, buchSiegel(rest))) {
      return { ok: false, grund: "WR-4-Vorgangsbuch wurde verändert." };
    }
    vor = hmac;
    erwarteteNr += 1;
    eintraege.push(obj);
  }
  return { ok: true, eintraege };
}

/**
 * Liest und prüft das gesamte HMAC-verkettete WR-4-Vorgangsbuch.
 * Fehlt die Datei: leere Liste. Manipuliert oder unlesbar: `{ ok: false, grund }`.
 */
export function wr4BuchLesen({ verz = undefined } = {}) {
  return unterWr4Sperre(() => wr4BuchLesenIntern({ verz }));
}

async function wr4BuchSchreibenIntern(eintrag, { verz = undefined } = {}) {
  if (!pfefferGesetzt()) {
    return { ok: false, grund: "CENTRIC_PFEFFER fehlt — WR-4-Vorgangsbuch ist nicht schreibbar." };
  }
  let d;
  try {
    d = await buchVerzeichnis(verz);
  } catch (e) {
    if (e instanceof EpochenFehler) return { ok: false, grund: epochenFehlerGrund(e) };
    return { ok: false, grund: "WR-4-Vorgangsbuch ist nicht schreibbar." };
  }
  const lesen = await wr4BuchLesenIntern({ verz: d });
  if (!lesen.ok) return { ok: false, grund: lesen.grund };
  const bisher = lesen.eintraege;
  const rest = {
    v: 1,
    nr: bisher.length + 1,
    zeit: new Date(Number.isFinite(eintrag.zeitMs) ? eintrag.zeitMs : Date.now()).toISOString(),
    ereignis: String(eintrag.ereignis || ""),
    ...(eintrag.fallId ? { fallId: String(eintrag.fallId) } : {}),
    ...(eintrag.vpId ? { vpId: String(eintrag.vpId) } : {}),
    ...(eintrag.traegerId ? { traegerId: String(eintrag.traegerId) } : {}),
    ...(eintrag.aktenzeichen ? { aktenzeichen: String(eintrag.aktenzeichen) } : {}),
    ...(eintrag.verfahren ? { verfahren: String(eintrag.verfahren) } : {}),
    ...(eintrag.akteur ? { akteur: textKurz(eintrag.akteur, 64) } : {}),
    ...(eintrag.grund ? { grund: textKurz(eintrag.grund, 120) } : {}),
    vor: bisher.length ? bisher[bisher.length - 1].hmac : "",
  };
  const komplett = { ...rest, hmac: buchSiegel(rest) };
  try {
    await mkdir(d, { recursive: true, mode: 0o700 });
    const fh = await open(path.join(d, WR4_VORGANGSBUCH), "a", 0o600);
    try {
      await fh.writeFile(`${JSON.stringify(komplett)}\n`);
      await fh.sync();
    } finally {
      await fh.close();
    }
    return { ok: true, eintrag: komplett };
  } catch {
    return { ok: false, grund: "WR-4-Vorgangsbuch ist nicht schreibbar." };
  }
}

/** Hängt einen Eintrag fälschungssicher (append + fsync) an das WR-4-Vorgangsbuch an. */
export function wr4BuchSchreiben(eintrag, { verz = undefined } = {}) {
  return unterWr4Sperre(() => wr4BuchSchreibenIntern(eintrag, { verz }));
}

/* --------------------------------------------------------------------------
   Vertrauenspersonen-Register (Default leer — KEINE Vorbefüllung!)
   -------------------------------------------------------------------------- */

function verfahrenGueltig(v) {
  const s = String(v || "").trim().toLowerCase();
  if (!s || WR4_VERBOTENE_VERFAHREN.includes(s)) return null;
  return WR4_VERFAHREN.includes(s) ? s : null;
}

async function registerLesenIntern(store) {
  const roh = await store.get(REGISTER_KEY, { type: "json" });
  if (!roh || typeof roh !== "object" || !Array.isArray(roh.eintraege)) return [];
  return roh.eintraege.filter((e) => e && typeof e === "object" && VP_ID_MUSTER.test(String(e.id || "")));
}

async function registerSchreibenIntern(store, eintraege) {
  await store.setJSON(REGISTER_KEY, { v: 1, eintraege });
}

/** Öffentliche Lesefunktion des Registers (ohne Klartext-Zugänge oder Alias-Hashes). Default: leere Liste. */
export async function wr4VertrauenspersonenListe(store) {
  const liste = await registerLesenIntern(store);
  return liste.map((e) => {
    const zugangKennungHash = istHex64(e.zugangKennungHash)
      ? e.zugangKennungHash
      : (typeof e.zugangKennung === "string" && e.zugangKennung ? wr4RegisterHash("wr4-zugang", e.zugangKennung) : null);
    const faktorIdHash = istHex64(e.faktorIdHash)
      ? e.faktorIdHash
      : (typeof e.faktorId === "string" && e.faktorId ? wr4RegisterHash("wr4-faktor", e.faktorId) : null);
    return {
      id: e.id,
      personId: e.personId,
      zugangKennungHash,
      faktorIdHash,
      verifikationsArt: e.verifikationsArt,
      hinterlegtVon: e.hinterlegtVon,
      hinterlegtAm: e.hinterlegtAm,
      wirksamAbMs: e.wirksamAbMs,
      status: e.status,
      widerrufenAm: e.widerrufenAm || null,
      widerrufenVon: e.widerrufenVon || null,
      widerrufGrund: e.widerrufGrund || null,
      notiz: e.notiz || null,
    };
  });
}

/**
 * Hinterlegt eine ausdrücklich benannte Vertrauensperson im WR-4-Register.
 * Erfordert `CENTRIC_BETREIBER_WR4_FREIGABE=1`.
 * Keine E-Mail-only-Verifikation, kein Mastercode, keine Selbstbenennung!
 */
export async function wr4VertrauenspersonHinterlegen({
  store,
  personId,
  zugangKennung,
  faktorId,
  verifikationsArt,
  hinterlegtVon,
  notiz = null,
  traeger = null,
  ms = Date.now(),
  env = process.env,
  verz = undefined,
}) {
  if (!wr4SchalterAn(env)) {
    return { ok: false, grund: "WR-4 Zweitfreigabe ist deaktiviert (CENTRIC_BETREIBER_WR4_FREIGABE nicht gesetzt)." };
  }
  const pId = textKurz(personId, 80);
  const zK = textKurz(zugangKennung, 128);
  const fId = textKurz(faktorId, 128);
  const verfahren = verfahrenGueltig(verifikationsArt);
  const von = textKurz(hinterlegtVon, 80);
  if (!pId || !zK || !fId || !von) {
    return { ok: false, grund: "personId, zugangKennung, faktorId und hinterlegtVon sind Pflicht." };
  }
  if (!verfahren) {
    return { ok: false, grund: "Unzulässige Verifikationsart (kein E-Mail-only, kein SMS, kein Mastercode)." };
  }
  if (personNorm(von) === personNorm(pId)) {
    return { ok: false, grund: "Vier-Augen-Verstoß: Eine Person darf sich nicht selbst als Vertrauensperson hinterlegen." };
  }
  if (traeger) {
    const tPruef = traegerPruefen(traeger) || traeger;
    const trAliase = traegerAliase(tPruef);
    const vpA = vpAliase(pId, zK, fId);
    if (mengenSchneidenSich(vpA.personen, trAliase.personen)
      || mengenSchneidenSich(vpA.zugaenge, trAliase.zugaenge)
      || mengenSchneidenSich(vpA.faktoren, trAliase.faktoren)) {
      return { ok: false, grund: "Vier-Augen-Verstoß: Vertrauensperson muss vom Träger und dessen Zugängen/Faktoren verschieden sein." };
    }
  }
  return unterWr4Sperre(async () => {
    if (!pfefferGesetzt()) {
      return { ok: false, grund: "CENTRIC_PFEFFER fehlt — WR-4-Register ist nicht schreibbar." };
    }
    const vpId = `vp-${randomBytes(8).toString("hex")}`;
    const buch = await wr4BuchSchreibenIntern({
      zeitMs: ms,
      ereignis: "vp-hinterlegt",
      vpId,
      verfahren,
      akteur: von,
    }, { verz });
    if (!buch.ok) return { ok: false, grund: buch.grund };

    const vpA = vpAliase(pId, zK, fId);
    const eintrag = {
      id: vpId,
      personId: pId,
      zugangKennungHash: wr4RegisterHash("wr4-zugang", zK),
      faktorIdHash: wr4RegisterHash("wr4-faktor", fId),
      zugangAliasHashes: [...new Set(vpA.zugaenge.map((z) => wr4RegisterHash("wr4-zugang-alias", z)))],
      personAliasHashes: [...new Set(vpA.personen.map((p) => wr4RegisterHash("wr4-person-alias", p)))],
      faktorAliasHashes: [...new Set(vpA.faktoren.map((f) => wr4RegisterHash("wr4-faktor-alias", f)))],
      verifikationsArt: verfahren,
      hinterlegtVon: von,
      hinterlegtAm: new Date(ms).toISOString(),
      wirksamAbMs: Number(ms),
      status: "aktiv",
      widerrufenAm: null,
      widerrufenVon: null,
      widerrufGrund: null,
      notiz: notiz ? textKurz(notiz, 120) : null,
    };
    const alt = await registerLesenIntern(store);
    await registerSchreibenIntern(store, [...alt, eintrag]);
    return { ok: true, id: vpId, wirksamAbMs: eintrag.wirksamAbMs, verifikationsArt: verfahren };
  });
}

/**
 * Widerruft eine Vertrauensperson dauerhaft.
 * Offene oder bereits freigegebene Fälle dieser Vertrauensperson werden sofort
 * widerrufen und ihr Token-Hash wird gelöscht.
 */
export async function wr4VertrauenspersonWiderrufen({
  store,
  vpId,
  widerrufenVon,
  grund = "widerrufen",
  ms = Date.now(),
  verz = undefined,
}) {
  if (!VP_ID_MUSTER.test(String(vpId || ""))) {
    return { ok: false, grund: "Unbekannte Vertrauensperson." };
  }
  const von = textKurz(widerrufenVon, 80) || "unbekannt";
  const g = textKurz(grund, 120) || "widerrufen";
  return unterWr4Sperre(async () => {
    const alt = await registerLesenIntern(store);
    const idx = alt.findIndex((e) => e.id === vpId);
    if (idx < 0) return { ok: false, grund: "Unbekannte Vertrauensperson." };

    const buch = await wr4BuchSchreibenIntern({
      zeitMs: ms,
      ereignis: "vp-widerrufen",
      vpId,
      akteur: von,
      grund: g,
    }, { verz });
    if (!buch.ok) return { ok: false, grund: buch.grund };

    const aktualisiert = alt.map((e, i) => (i === idx
      ? { ...e, status: "widerrufen", widerrufenAm: new Date(ms).toISOString(), widerrufenVon: von, widerrufGrund: g }
      : e));
    await registerSchreibenIntern(store, aktualisiert);

    /* Alle laufenden Fälle dieser Vertrauensperson sofort widerrufen (Token entfernen). */
    let widerrufeneFaelle = 0;
    try {
      const { blobs } = await store.list({ prefix: "betreiber-wr4:fall:" });
      for (const b of blobs) {
        const f = await store.get(b.key, { type: "json" });
        if (!f || !LAUFEND.includes(f.stand)) continue;
        if (f.freigabe && f.freigabe.vpId === vpId) {
          await store.setJSON(b.key, {
            ...f,
            stand: "widerrufen",
            token: null,
            widerrufenAm: new Date(ms).toISOString(),
            widerrufenVon: von,
            widerrufGrund: "vp-widerrufen",
          });
          await wr4BuchSchreibenIntern({
            zeitMs: ms,
            ereignis: "fall-widerrufen",
            fallId: f.fallId,
            vpId,
            akteur: von,
            grund: "vp-widerrufen",
          }, { verz });
          widerrufeneFaelle += 1;
        }
      }
    } catch { /* das externe Buch hält vp-widerrufen bereits dauerhaft fest! */ }

    return { ok: true, vpId, widerrufeneFaelle };
  });
}

/* --------------------------------------------------------------------------
   Frist- und Zustandslogik (analog kontowiederherstellung.mjs)
   -------------------------------------------------------------------------- */

const innerhalb = (t0, dauer, ms) =>
  Number.isFinite(t0) && Number.isFinite(ms) && ms >= t0 - WR4_UHR_TOLERANZ_MS && ms < t0 + dauer;

export function wr4WirksamerStand(fall, ms, ep) {
  if (!fall || typeof fall !== "object" || typeof fall.stand !== "string") return "abgelaufen";
  if (ENDZUSTAENDE.includes(fall.stand)) return fall.stand;
  if (!LAUFEND.includes(fall.stand)) return "abgelaufen";
  if (fall.epocheGebunden === true && (!ep || !ep.gebunden)) return "abgelaufen";
  if (ep && ep.gebunden && (!ep.epoche || !fall.epocheGebunden || fall.epoche !== ep.epoche)) return "abgelaufen";
  if (!innerhalb(fall.eroeffnetMs, WR4_ANTRAG_FRIST_MS, ms)) return "abgelaufen";
  if (fall.stand === "freigegeben") {
    if (!fall.token || !innerhalb(fall.token.ausgestelltMs, WR4_TOKEN_FRIST_MS, ms) || !(ms < fall.token.bisMs)) {
      return "abgelaufen";
    }
  }
  return fall.stand;
}

const betreiberCodeFaktorId = (schluessel) =>
  createHash("sha256").update(`betreiber-code:${schluessel}`).digest("hex");

function zugangVarianten(wert) {
  const w = typeof wert === "string" ? wert.trim() : "";
  if (!w) return [];
  const aus = new Set([w]);
  try {
    const neu = ablageSchluessel(w);
    if (neu) aus.add(neu);
  } catch { /* ohne Pfeffer nur Alt-Hash */ }
  try {
    const alt = altHash(w);
    if (alt) aus.add(alt);
  } catch { /* leer */ }
  return [...aus];
}

function personVarianten(personId, zVar) {
  const p = typeof personId === "string" ? personId.trim() : "";
  const aus = new Set(zVar.map((z) => `betreiber:${z}`));
  if (p) {
    const pLow = p.toLowerCase();
    aus.add(pLow);
    if (pLow.startsWith("betreiber:")) {
      for (const z of zugangVarianten(p.slice("betreiber:".length))) aus.add(`betreiber:${z}`);
    }
  }
  return [...aus];
}

function mengenSchneidenSich(aListe, bListe) {
  let treffer = false;
  for (const a of aListe) {
    for (const b of bListe) {
      if (gleichFest(a, b)) treffer = true;
    }
  }
  return treffer;
}

function traegerAliase(traeger) {
  const zSet = new Set([
    ...zugangVarianten(traeger && traeger.zugangKennung),
    ...zugangVarianten(traeger && traeger.altZugangKennung),
  ]);
  const zVar = [...zSet];
  const personen = personVarianten(traeger && traeger.personId, zVar);
  const faktoren = new Set([
    ...(traeger && traeger.id ? [String(traeger.id)] : []),
    ...(traeger && traeger.faktorKennung ? [String(traeger.faktorKennung)] : []),
    ...zVar.map((z) => betreiberCodeFaktorId(z)),
  ]);
  return { zugaenge: zVar, personen, faktoren: [...faktoren] };
}

function vpAliase(personId, zugangKennung, faktorId) {
  const zVar = zugangVarianten(zugangKennung);
  const personen = personVarianten(personId, zVar);
  const faktoren = new Set([
    ...(faktorId ? [String(faktorId)] : []),
    ...zVar.map((z) => betreiberCodeFaktorId(z)),
  ]);
  return { zugaenge: zVar, personen, faktoren: [...faktoren] };
}

function vpImBuchGueltig(vp, buchEintraege, vorMs = Infinity) {
  if (!vp || vp.status !== "aktiv") return { ok: false, grund: "Vertrauensperson ist nicht aktiv." };
  if (buchEintraege.some((e) => e && e.ereignis === "vp-widerrufen" && e.vpId === vp.id)) {
    return { ok: false, grund: "Diese Vertrauensperson wurde widerrufen." };
  }
  const vpVerfahren = verfahrenGueltig(vp.verifikationsArt);
  if (!vpVerfahren || vp.verifikationsArt !== vpVerfahren) {
    return { ok: false, grund: "Unzulässige Verifikationsart der Vertrauensperson." };
  }
  if (!vp.hinterlegtVon || personNorm(vp.hinterlegtVon) === personNorm(vp.personId)) {
    return { ok: false, grund: "Vier-Augen-Verstoß: Eine Person darf sich nicht selbst als Vertrauensperson hinterlegen." };
  }
  const vpBuch = buchEintraege.find((e) => e && e.ereignis === "vp-hinterlegt" && e.vpId === vp.id);
  if (!vpBuch) {
    return { ok: false, grund: "Vertrauensperson ist nicht im externen WR-4-Vorgangsbuch bestätigt." };
  }
  if (vpBuch.verfahren !== vpVerfahren) {
    return { ok: false, grund: "Verifikationsart der Vertrauensperson stimmt nicht mit dem Vorgangsbuch überein." };
  }
  if (vpBuch.akteur && personNorm(vpBuch.akteur) === personNorm(vp.personId)) {
    return { ok: false, grund: "Vier-Augen-Verstoß: Selbstbenennung laut Vorgangsbuch." };
  }
  if (Number.isFinite(vorMs)) {
    const buchZeitMs = Date.parse(vpBuch.zeit);
    if (!Number.isFinite(vp.wirksamAbMs) || vp.wirksamAbMs >= vorMs
      || !Number.isFinite(buchZeitMs) || buchZeitMs >= vorMs) {
      return { ok: false, grund: "Vertrauensperson muss bereits vor Eröffnung des Falls hinterlegt gewesen sein." };
    }
  }
  return { ok: true };
}

/** Exportierte Prüfung einer Vertrauensperson gegen das integritätsgeprüfte WR-4-Vorgangsbuch. */
export const wr4VpImBuchGueltig = vpImBuchGueltig;

const hatHashEintrag = (vp) =>
  istHex64(vp.zugangKennungHash) && istHex64(vp.faktorIdHash)
  && Array.isArray(vp.zugangAliasHashes) && Array.isArray(vp.personAliasHashes) && Array.isArray(vp.faktorAliasHashes);

function traegerPruefen(traeger) {
  if (!traeger || typeof traeger !== "object") return null;
  const id = textKurz(traeger.id, 128);
  const personId = textKurz(traeger.personId, 128);
  const zugangKennung = textKurz(traeger.zugangKennung, 128);
  const altZugangKennung = traeger.altZugangKennung ? textKurz(traeger.altZugangKennung, 128) : "";
  const faktorKennung = textKurz(traeger.faktorKennung || "keiner", 128);
  if (!id || !personId || !zugangKennung) return null;
  return {
    id,
    personId,
    zugangKennung,
    ...(altZugangKennung && altZugangKennung !== zugangKennung ? { altZugangKennung } : {}),
    faktorKennung,
  };
}

function vierAugenVerstoss(vp, traeger, bestaetigung = null) {
  if (!vp || !traeger) return "Daten fehlen.";
  if (vp.status !== "aktiv") return "Vertrauensperson ist nicht aktiv.";
  const vpVerfahren = verfahrenGueltig(vp.verifikationsArt);
  if (!vpVerfahren || vp.verifikationsArt !== vpVerfahren) return "Unzulässige Verifikationsart der Vertrauensperson.";
  if (!vp.hinterlegtVon || personNorm(vp.hinterlegtVon) === personNorm(vp.personId)) {
    return "Vier-Augen-Verstoß: Eine Person darf sich nicht selbst als Vertrauensperson hinterlegen.";
  }
  if (personNorm(vp.personId) === personNorm(traeger.personId)) {
    return "Vier-Augen-Verstoß: Träger darf nicht eigene Vertrauensperson sein.";
  }
  const trAliase = traegerAliase(traeger);
  let hashesModus = false;
  if (hatHashEintrag(vp)) {
    hashesModus = true;
    if (!pfefferGesetzt()) return "CENTRIC_PFEFFER fehlt — Vier-Augen-Prüfung nicht möglich.";
    if (mengenSchneidenSich(vp.personAliasHashes, trAliase.personen.map((p) => wr4RegisterHash("wr4-person-alias", p)))) {
      return "Vier-Augen-Verstoß: Träger darf nicht eigene Vertrauensperson sein.";
    }
    if (mengenSchneidenSich(vp.zugangAliasHashes, trAliase.zugaenge.map((z) => wr4RegisterHash("wr4-zugang-alias", z)))) {
      return "Vier-Augen-Verstoß: Zugänge müssen verschieden sein.";
    }
    if (mengenSchneidenSich(vp.faktorAliasHashes, trAliase.faktoren.map((f) => wr4RegisterHash("wr4-faktor-alias", f)))) {
      return "Vier-Augen-Verstoß: Faktoren müssen verschieden sein.";
    }
  } else if (typeof vp.zugangKennung === "string" && vp.zugangKennung
    && typeof vp.faktorId === "string" && vp.faktorId
    && !vp.zugangKennungHash && !vp.faktorIdHash) {
    const vpA = vpAliase(vp.personId, vp.zugangKennung, vp.faktorId);
    if (mengenSchneidenSich(vpA.personen, trAliase.personen)) return "Vier-Augen-Verstoß: Träger darf nicht eigene Vertrauensperson sein.";
    if (mengenSchneidenSich(vpA.zugaenge, trAliase.zugaenge)) return "Vier-Augen-Verstoß: Zugänge müssen verschieden sein.";
    if (mengenSchneidenSich(vpA.faktoren, trAliase.faktoren)) return "Vier-Augen-Verstoß: Faktoren müssen verschieden sein.";
  } else {
    return "Unvollständiger oder beschädigter Registereintrag der Vertrauensperson.";
  }
  if (bestaetigung) {
    const bestZ = String(bestaetigung.zugangKennung || "");
    const bestF = String(bestaetigung.faktorId || "");
    if (hashesModus) {
      if (!hashBytesGleich(wr4RegisterHash("wr4-zugang", bestZ), vp.zugangKennungHash)) {
        return "Zugang der Vertrauensperson stimmt nicht.";
      }
      if (!hashBytesGleich(wr4RegisterHash("wr4-faktor", bestF), vp.faktorIdHash)) {
        return "Zweiter Faktor der Vertrauensperson stimmt nicht.";
      }
    } else {
      if (!gleichFest(bestZ, String(vp.zugangKennung))) return "Zugang der Vertrauensperson stimmt nicht.";
      if (!gleichFest(bestF, String(vp.faktorId))) return "Zweiter Faktor der Vertrauensperson stimmt nicht.";
    }
    if (bestaetigung.personId !== undefined && bestaetigung.personId !== null
      && (personNorm(bestaetigung.personId) !== personNorm(vp.personId) || personNorm(bestaetigung.personId) === personNorm(traeger.personId))) {
      return "Vier-Augen-Verstoß: Personenkennung der Bestätigung stimmt nicht mit der Vertrauensperson überein.";
    }
    if (verfahrenGueltig(bestaetigung.verfahren) !== vpVerfahren) {
      return "Bestätigungsverfahren stimmt nicht mit der hinterlegten Verifikationsart der Vertrauensperson überein.";
    }
    const bestA = vpAliase(bestaetigung.personId ?? vp.personId, bestZ, bestF);
    if (mengenSchneidenSich(bestA.zugaenge, trAliase.zugaenge)) return "Vier-Augen-Verstoß: Zugänge müssen verschieden sein.";
    if (mengenSchneidenSich(bestA.faktoren, trAliase.faktoren)) return "Vier-Augen-Verstoß: Faktoren müssen verschieden sein.";
  }
  return null;
}

/**
 * Lesende Vier-Augen-, Buch- und Hash-Prüfung (für CLI --dry-run, ohne Hash- oder
 * Alias-Details nach außen zu geben).
 */
export async function wr4VierAugenPruefen({
  store,
  traeger,
  vpId = null,
  bestaetigung = null,
  buchEintraege,
  vorMs = Infinity,
}) {
  const t = traegerPruefen(traeger);
  if (!t) return { ok: false, grund: "Unvollständige Trägerangaben." };
  const register = await registerLesenIntern(store);
  if (vpId !== null) {
    const vp = register.find((v) => v.id === vpId);
    if (!vp) return { ok: false, grund: "Vertrauensperson nicht im Register hinterlegt." };
    const buchPruef = vpImBuchGueltig(vp, buchEintraege, vorMs);
    if (!buchPruef.ok) return { ok: false, grund: buchPruef.grund };
    const verstoss = vierAugenVerstoss(vp, t, bestaetigung);
    if (verstoss) return { ok: false, grund: verstoss };
    return { ok: true, anzahl: 1 };
  }
  const imBuchAktiv = register.filter((v) => vpImBuchGueltig(v, buchEintraege, vorMs).ok);
  if (imBuchAktiv.length === 0) {
    return { ok: false, grund: "Keine aktive Vertrauensperson hinterlegt — Betreiber-Wiederherstellung bleibt gesperrt." };
  }
  const geeignet = imBuchAktiv.filter((v) => !vierAugenVerstoss(v, t));
  if (geeignet.length === 0) {
    return { ok: false, grund: "Vier-Augen-Verstoß: Keine vom Träger verschiedene aktive Vertrauensperson hinterlegt." };
  }
  return { ok: true, anzahl: geeignet.length };
}

/**
 * Eröffnet einen WR-4-Wiederherstellungsfall für einen Betreiberträger.
 * Erfordert `CENTRIC_BETREIBER_WR4_FREIGABE=1` und mindestens eine aktive
 * Vertrauensperson im Register (fail-closed bei leerem Register!).
 */
export async function wr4FallEroeffnen({
  store,
  traeger,
  ms = Date.now(),
  env = process.env,
  verz = undefined,
}) {
  if (!wr4SchalterAn(env)) {
    return { ok: false, grund: "WR-4 Zweitfreigabe ist deaktiviert (CENTRIC_BETREIBER_WR4_FREIGABE nicht gesetzt)." };
  }
  const t = traegerPruefen(traeger);
  if (!t) return { ok: false, grund: "Unvollständige Trägerangaben." };
  return unterWr4Sperre(async () => {
    const buchStand = await wr4BuchLesenIntern({ verz });
    if (!buchStand.ok) return { ok: false, grund: buchStand.grund };
    const widerrufeneVps = new Set(
      buchStand.eintraege.filter((e) => e.ereignis === "vp-widerrufen" && e.vpId).map((e) => e.vpId),
    );
    const register = await registerLesenIntern(store);
    const aktiveVp = register.filter((v) => v.status === "aktiv"
      && !widerrufeneVps.has(v.id)
      && vpImBuchGueltig(v, buchStand.eintraege).ok
      && !vierAugenVerstoss(v, t));
    if (aktiveVp.length === 0) {
      return { ok: false, grund: "Keine aktive Vertrauensperson hinterlegt — Betreiber-Wiederherstellung bleibt gesperrt." };
    }
    const ep = await faktorEpoche();
    if (ep.gebunden && !ep.epoche) {
      return { ok: false, grund: "Schlüsselepoche nicht feststellbar — fail-closed Abbruch." };
    }
    const fallId = wr4FallKennungNeu();
    const bisMs = ms + WR4_ANTRAG_FRIST_MS;
    const buch = await wr4BuchSchreibenIntern({
      zeitMs: ms,
      ereignis: "fall-eroeffnet",
      fallId,
      traegerId: sha256Hex(`wr4-traeger:${t.id}`).slice(0, 16),
    }, { verz });
    if (!buch.ok) return { ok: false, grund: buch.grund };

    const fall = {
      v: 1,
      fallId,
      traeger: { ...t },
      stand: "offen",
      eroeffnetMs: ms,
      bisMs,
      epoche: ep.gebunden ? ep.epoche : null,
      epocheGebunden: ep.gebunden === true,
      freigabe: null,
      token: null,
      widerrufenAm: null,
      widerrufenVon: null,
      widerrufGrund: null,
      eingeloestAm: null,
    };
    await store.setJSON(FALL_KEY(fallId), fall);
    await store.setJSON(TRAEGER_KEY(t.id), { fallId, aktualisiertMs: ms });
    return { ok: true, fallId, bisMs };
  });
}

/**
 * Zweitfreigabe eines offenen WR-4-Falls durch eine explizit hinterlegte,
 * aktive Vertrauensperson. Gibt das Einmal-Token genau einmal zurück
 * (gespeichert wird ausschließlich der gebundene SHA-256-Hash).
 */
export async function wr4FallFreigeben({
  store,
  fallId,
  vpId,
  bestaetigung,
  ms = Date.now(),
  env = process.env,
  verz = undefined,
}) {
  if (!wr4SchalterAn(env)) {
    return { ok: false, grund: "WR-4 Zweitfreigabe ist deaktiviert (CENTRIC_BETREIBER_WR4_FREIGABE nicht gesetzt)." };
  }
  const fKey = wr4FallKennungLesen(fallId);
  if (!fKey) return { ok: false, grund: "Ungültige Fallkennung." };
  if (!VP_ID_MUSTER.test(String(vpId || ""))) return { ok: false, grund: "Ungültige Vertrauensperson." };
  if (!bestaetigung || typeof bestaetigung !== "object") return { ok: false, grund: "Bestätigungsangaben fehlen." };

  const verfahren = verfahrenGueltig(bestaetigung.verfahren);
  if (!verfahren) {
    return { ok: false, grund: "Unzulässiges Bestätigungsverfahren (kein E-Mail-only, kein SMS, kein Mastercode)." };
  }
  const az = typeof bestaetigung.aktenzeichen === "string" ? bestaetigung.aktenzeichen.trim() : "";
  if (!WR4_AKTENZEICHEN_MUSTER.test(az)) {
    return { ok: false, grund: "Gültiges Aktenzeichen der Identitätsprüfung ist Pflicht." };
  }

  return unterWr4Sperre(async () => {
    const buchStand = await wr4BuchLesenIntern({ verz });
    if (!buchStand.ok) return { ok: false, grund: buchStand.grund };
    if (buchStand.eintraege.some((e) => e.ereignis === "vp-widerrufen" && e.vpId === vpId)) {
      return { ok: false, grund: "Diese Vertrauensperson wurde widerrufen." };
    }
    if (buchStand.eintraege.some((e) =>
      e.fallId === fKey
      && WR4_FREIGABE_SPERR_EREIGNISSE.includes(e.ereignis))) {
      return { ok: false, grund: "Fall wurde bereits freigegeben, verwendet, widerrufen oder ist abgelaufen." };
    }
    const fall = await store.get(FALL_KEY(fKey), { type: "json" });
    if (!fall || fall.fallId !== fKey || !fall.traeger) return { ok: false, grund: "Fall nicht gefunden." };
    const ep = await faktorEpoche();
    if (ep.gebunden && !ep.epoche) {
      return { ok: false, grund: "Schlüsselepoche nicht feststellbar — fail-closed Abbruch." };
    }
    const stand = wr4WirksamerStand(fall, ms, ep);
    if (stand !== "offen") {
      if (stand === "abgelaufen" && LAUFEND.includes(fall.stand)) {
        await store.setJSON(FALL_KEY(fKey), { ...fall, stand: "abgelaufen", token: null });
        await wr4BuchSchreibenIntern({ zeitMs: ms, ereignis: "fall-abgelaufen", fallId: fKey }, { verz });
      }
      return { ok: false, grund: `Fall kann nicht freigegeben werden (Stand: ${stand}).` };
    }
    const register = await registerLesenIntern(store);
    const vp = register.find((v) => v.id === vpId);
    if (!vp) return { ok: false, grund: "Vertrauensperson nicht im Register hinterlegt." };
    const buchPruef = vpImBuchGueltig(vp, buchStand.eintraege, fall.eroeffnetMs);
    if (!buchPruef.ok) return { ok: false, grund: buchPruef.grund };
    const verstoss = vierAugenVerstoss(vp, fall.traeger, bestaetigung);
    if (verstoss) return { ok: false, grund: verstoss };

    const token = wr4TokenNeu();
    const tokenBisMs = Math.min(ms + WR4_TOKEN_FRIST_MS, fall.eroeffnetMs + WR4_ANTRAG_FRIST_MS);
    const hash = wr4TokenHash(fKey, fall.traeger.id, fall.traeger.faktorKennung, token);

    const buch = await wr4BuchSchreibenIntern({
      zeitMs: ms,
      ereignis: "fall-freigegeben",
      fallId: fKey,
      vpId: vp.id,
      traegerId: sha256Hex(`wr4-traeger:${fall.traeger.id}`).slice(0, 16),
      aktenzeichen: az,
      verfahren,
    }, { verz });
    if (!buch.ok) return { ok: false, grund: buch.grund };

    await store.setJSON(FALL_KEY(fKey), {
      ...fall,
      stand: "freigegeben",
      freigabe: {
        vpId: vp.id,
        personId: vp.personId,
        verfahren,
        aktenzeichen: az,
        freigegebenMs: ms,
        freigegebenAm: new Date(ms).toISOString(),
      },
      token: {
        hash,
        ausgestelltMs: ms,
        bisMs: tokenBisMs,
      },
    });
    return { ok: true, fallId: fKey, token, tokenBisMs };
  });
}

/** Widerruft einen offenen oder freigegebenen WR-4-Fall dauerhaft. */
export async function wr4FallZurueckziehen({
  store,
  fallId,
  von,
  grund = "zurueckgezogen",
  ms = Date.now(),
  verz = undefined,
}) {
  const fKey = wr4FallKennungLesen(fallId);
  if (!fKey) return { ok: false, grund: "Ungültige Fallkennung." };
  return unterWr4Sperre(async () => {
    const buchStand = await wr4BuchLesenIntern({ verz });
    if (!buchStand.ok) return { ok: false, grund: buchStand.grund };
    if (buchStand.eintraege.some((e) => e.fallId === fKey && WR4_END_EREIGNISSE.includes(e.ereignis))) {
      return { ok: false, grund: "Fall ist bereits abgeschlossen (laut Vorgangsbuch)." };
    }
    const fall = await store.get(FALL_KEY(fKey), { type: "json" });
    if (!fall || fall.fallId !== fKey || !fall.traeger) return { ok: false, grund: "Fall nicht gefunden." };
    if (ENDZUSTAENDE.includes(fall.stand)) {
      return { ok: false, grund: `Fall ist bereits abgeschlossen (${fall.stand}).` };
    }
    const buch = await wr4BuchSchreibenIntern({
      zeitMs: ms,
      ereignis: "fall-widerrufen",
      fallId: fKey,
      vpId: fall.freigabe ? fall.freigabe.vpId : undefined,
      akteur: textKurz(von, 80) || "unbekannt",
      grund: textKurz(grund, 120) || "zurueckgezogen",
    }, { verz });
    if (!buch.ok) return { ok: false, grund: buch.grund };
    await store.setJSON(FALL_KEY(fKey), {
      ...fall,
      stand: "widerrufen",
      token: null,
      widerrufenAm: new Date(ms).toISOString(),
      widerrufenVon: textKurz(von, 80) || "unbekannt",
      widerrufGrund: textKurz(grund, 120) || "zurueckgezogen",
    });
    return { ok: true, fallId: fKey };
  });
}

/**
 * Prüft die WR-4-Zweitfreigabe vor dem Offline-Zurücksetzen eines Betreiber-2FA-Faktors.
 * Gibt bei Erfolg `{ ok: true, fallId, vpId }` zurück und schreibt
 * zweiphasig `fall-eingeloest-beginn` ins externe Buch (Anti-Replay auch nach Backup-Rollback!).
 * @returns {Promise<{ok: boolean, fallId?: string, vpId?: string, grund?: string}>}
 */
export async function wr4FreigabePruefenUndVormerken({
  store,
  fallId,
  token,
  traeger,
  ms = Date.now(),
  env = process.env,
  verz = undefined,
}) {
  if (!wr4SchalterAn(env)) {
    return {
      ok: false,
      grund: "WR-4 Zweitfreigabe ist nicht aktiviert (CENTRIC_BETREIBER_WR4_FREIGABE) — Zurücksetzen gesperrt",
    };
  }
  const fKey = wr4FallKennungLesen(fallId);
  if (!fKey) {
    return { ok: false, grund: "Gültige WR-4-Fallkennung (--fall) fehlt" };
  }
  const tok = typeof token === "string" ? token.trim() : "";
  if (!tok) {
    return { ok: false, grund: "WR-4-Zweitfreigabe-Token fehlt" };
  }
  const t = traegerPruefen(traeger);
  if (!t) {
    return { ok: false, grund: "Unvollständige Trägerangaben" };
  }

  return unterWr4Sperre(async () => {
    const buchStand = await wr4BuchLesenIntern({ verz });
    if (!buchStand.ok) {
      return { ok: false, grund: buchStand.grund };
    }
    if (buchStand.eintraege.some((e) =>
      e.fallId === fKey
      && WR4_END_EREIGNISSE.includes(e.ereignis))) {
      return { ok: false, grund: "WR-4-Fall wurde bereits verwendet, widerrufen oder ist abgelaufen" };
    }

    const register = await registerLesenIntern(store);
    if (register.filter((v) => v.status === "aktiv").length === 0) {
      return { ok: false, grund: "Keine aktive Vertrauensperson hinterlegt — Zurücksetzen gesperrt" };
    }

    const fall = await store.get(FALL_KEY(fKey), { type: "json" });
    if (!fall || fall.fallId !== fKey || !fall.traeger) {
      return { ok: false, grund: "WR-4-Zweitfreigabefall nicht gefunden" };
    }
    const ep = await faktorEpoche();
    if (ep.gebunden && !ep.epoche) {
      return { ok: false, grund: "Schlüsselepoche nicht feststellbar — fail-closed Abbruch." };
    }
    const stand = wr4WirksamerStand(fall, ms, ep);
    if (stand !== "freigegeben") {
      if (stand === "abgelaufen" && LAUFEND.includes(fall.stand)) {
        await store.setJSON(FALL_KEY(fKey), { ...fall, stand: "abgelaufen", token: null });
        await wr4BuchSchreibenIntern({ zeitMs: ms, ereignis: "fall-abgelaufen", fallId: fKey }, { verz });
      }
      return { ok: false, grund: `WR-4-Fall ist nicht freigegeben (Stand: ${stand})` };
    }
    if (fall.traeger.id !== t.id
      || String(fall.traeger.personId) !== String(t.personId)
      || !gleichFest(fall.traeger.zugangKennung, t.zugangKennung)
      || !gleichFest(fall.traeger.faktorKennung, t.faktorKennung)) {
      await wr4BuchSchreibenIntern({ zeitMs: ms, ereignis: "fall-abgewiesen", fallId: fKey, grund: "traeger-abweichung" }, { verz });
      return { ok: false, grund: "WR-4-Fall gehört nicht zu diesem Betreiberzugang oder Faktorzustand" };
    }
    if (!fall.freigabe || !fall.token || typeof fall.token.hash !== "string") {
      return { ok: false, grund: "WR-4-Freigabe oder Token-Hash fehlt" };
    }
    const vpId = fall.freigabe.vpId;
    if (buchStand.eintraege.some((e) => e.ereignis === "vp-widerrufen" && e.vpId === vpId)) {
      return { ok: false, grund: "Die freigebende Vertrauensperson wurde widerrufen" };
    }
    const vp = register.find((v) => v.id === vpId);
    if (!vp) return { ok: false, grund: "Die freigebende Vertrauensperson ist nicht mehr hinterlegt" };
    const buchPruef = vpImBuchGueltig(vp, buchStand.eintraege, fall.eroeffnetMs);
    if (!buchPruef.ok) return { ok: false, grund: buchPruef.grund };
    const freigabeVerfahren = verfahrenGueltig(fall.freigabe.verfahren);
    const vpVerfahren = verfahrenGueltig(vp.verifikationsArt);
    if (!freigabeVerfahren) {
      return { ok: false, grund: "Unzulässiges Freigabeverfahren" };
    }
    const verstoss = vierAugenVerstoss(vp, t);
    if (verstoss) {
      await wr4BuchSchreibenIntern({ zeitMs: ms, ereignis: "fall-abgewiesen", fallId: fKey, vpId, grund: "vier-augen-verstoss" }, { verz });
      return { ok: false, grund: verstoss };
    }
    if (fall.freigabe.verfahren !== freigabeVerfahren || freigabeVerfahren !== vpVerfahren) {
      await wr4BuchSchreibenIntern({ zeitMs: ms, ereignis: "fall-abgewiesen", fallId: fKey, vpId, grund: "verfahren-abweichung" }, { verz });
      return { ok: false, grund: "Freigabeverfahren stimmt nicht mit der hinterlegten Verifikationsart der Vertrauensperson überein." };
    }
    const erwarteterHash = wr4TokenHash(fKey, t.id, t.faktorKennung, tok);
    if (!hashBytesGleich(fall.token.hash, erwarteterHash)) {
      await wr4BuchSchreibenIntern({ zeitMs: ms, ereignis: "fall-abgewiesen", fallId: fKey, vpId, grund: "token-falsch" }, { verz });
      return { ok: false, grund: "WR-4-Zweitfreigabe-Token stimmt nicht" };
    }

    const beginn = await wr4BuchSchreibenIntern({
      zeitMs: ms,
      ereignis: "fall-eingeloest-beginn",
      fallId: fKey,
      vpId,
      traegerId: sha256Hex(`wr4-traeger:${t.id}`).slice(0, 16),
      aktenzeichen: fall.freigabe.aktenzeichen,
      verfahren: fall.freigabe.verfahren,
    }, { verz });
    if (!beginn.ok) return { ok: false, grund: beginn.grund };

    return { ok: true, fallId: fKey, vpId };
  });
}

/** Schließt einen vorgemerkten WR-4-Fall als endgültig eingelöst ab (Token entfernt). */
export async function wr4FallAbschliessen({ store, fallId, vpId, traegerId, ms = Date.now(), verz = undefined }) {
  const fKey = wr4FallKennungLesen(fallId);
  if (!fKey) return { ok: false, grund: "Ungültige Fallkennung" };
  return unterWr4Sperre(async () => {
    const fall = await store.get(FALL_KEY(fKey), { type: "json" });
    if (fall && fall.fallId === fKey) {
      await store.setJSON(FALL_KEY(fKey), {
        ...fall,
        stand: "eingeloest",
        token: null,
        eingeloestAm: new Date(ms).toISOString(),
      });
    }
    const buch = await wr4BuchSchreibenIntern({
      zeitMs: ms,
      ereignis: "fall-eingeloest",
      fallId: fKey,
      vpId,
      traegerId: sha256Hex(`wr4-traeger:${traegerId}`).slice(0, 16),
    }, { verz });
    return buch.ok ? { ok: true } : { ok: false, grund: buch.grund };
  });
}
