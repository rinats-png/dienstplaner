/* ==========================================================================
   ÄNDERUNGSÜBERSICHT — ABLAGE DES „SEIT-LETZTEM-BESUCH“-STANDES (WP-I24, F15)

   Wo steht, was die Person beim letzten Mal gesehen hat? Hier: ein Schnappschuss der ZELLEN (je Person und Tag die
   Dienstart-Kennung, engine/aenderungen.mjs `planZellen`) je Raum und Person. Nicht mehr:

   - Keine Namen, keine Abwesenheiten, keine Gründe, keine Notizen, nichts aus Personalstammdaten: nur Personenkennung,
     Tag, Dienstart-Kennung, Kurzname und Zeiten der Dienstarten (Planinhalt, den die Person selbst sehen darf).
   - Art „voll“ (Leitung, Planung: der Plan des Betriebs in ihrer Sicht) oder „eigen“ (Beschäftigte: nur ihre eigene Person).
     Ein Schnappschuss der einen Art wird nie als der anderen gelesen (Rollenwechsel ⇒ kein Vergleich, bis neu quittiert).
   - Schlüssel `aenderungsstand:<raum, URL-kodiert>:<person, URL-kodiert>`: genau ein Eintrag je Person. Beim Lesen müssen
     Raum, Person, Betrieb (Mandantenkennung) und Art des Eintrags zum Schlüssel UND zur Sitzung passen; sonst: kein Stand.
   - Aufbewahrung: STAND_FRIST_TAGE (60) ab dem Quittieren; ein älterer Eintrag gilt als nicht vorhanden (beim Lesen);
     gelöscht wird er vom täglichen Aufräumlauf (aufraeumen.mjs, `standBereinigen`), überschrieben beim nächsten „Gesehen“.
     Raumlöschung nimmt den ganzen Präfix mit (raumloeschung.mjs).
   - Größe: höchstens STAND_ZELLEN_MAX Zellen roh; für art „voll“ bis STAND_ZELLEN_VOLL_MAX (kompakte RLE-Darstellung `rle-1`)
     mit hartem STAND_JSON_BYTES_MAX (512 kB) vor dem Schreiben. Art „eigen“ bleibt strikt auf <= 1 Person / <= 62 Zellen begrenzt.
     Bestehende Stände ohne `kodierung` bleiben vollständig rückwärtskompatibel lesbar.

   Der Speicher wird eingereicht (`store` mit get/setJSON/delete/list, im Betrieb getStore("centric")); dieses Modul
   importiert die Ablage nicht. Kein Netz, keine Umgebungsvariable.
   ========================================================================== */
import { zellenGueltig, AENDERUNGEN_GRENZEN } from "./engine/aenderungen.mjs";

export const STAND_VERSION = 1;
export const STAND_FRIST_TAGE = 60;
export const STAND_ZELLEN_MAX = 30000;
export const STAND_ZELLEN_VOLL_MAX = 130000;
export const STAND_ZELLEN_EIGEN_MAX = 62;
export const STAND_JSON_BYTES_MAX = 512 * 1024;
export const STAND_KODIERUNG_RLE = "rle-1";
export const STAND_ARTEN = Object.freeze(["voll", "eigen"]);
const TAG_MS = 86400_000;
const TEXT_ENCODER = new TextEncoder();
const RLE_SYM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const RLE_SYM_LEN = RLE_SYM.length;
const RLE_KEYS = ["bis", "dienste", "palette", "personen", "version", "von", "zeilen"];
const TAG_MUSTER = /^\d{4}-\d{2}-\d{2}$/;

const enc = (x) => encodeURIComponent(String(x));
export const standSchluessel = (raum, person) => `aenderungsstand:${enc(raum)}:${enc(person)}`;
export const standPraefix = (raum) => `aenderungsstand:${enc(raum)}:`;
const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const nichtLeer = (x) => typeof x === "string" && x.length > 0 && x.length <= 200;
const hatEigen = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const istTag = (s) => typeof s === "string" && TAG_MUSTER.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

const kopfOk = (k) => istObj(k) && nichtLeer(k.raum) && nichtLeer(k.person) && k.betrieb !== undefined && k.betrieb !== null
  && String(k.betrieb).length > 0 && String(k.betrieb).length <= 200 && STAND_ARTEN.includes(k.art);

const tageAnzahl = (z) => Math.round((Date.parse(`${z.bis}T00:00:00Z`) - Date.parse(`${z.von}T00:00:00Z`)) / TAG_MS) + 1;
const zellenAnzahl = (z) => z.personen.length * tageAnzahl(z);
const eigenOk = (person, z) => z.personen.length <= 1 && zellenAnzahl(z) <= STAND_ZELLEN_EIGEN_MAX
  && z.personen.every((id) => id === String(person));
const rleSymbol = (i) => (i < RLE_SYM_LEN ? RLE_SYM[i] : `~${i.toString(36)};`);

function rleZeilePacken(arr, idxByVal) {
  let out = "";
  let i = 0;
  while (i < arr.length) {
    const val = arr[i];
    let run = 1;
    while (i + run < arr.length && arr[i + run] === val) run += 1;
    const sym = rleSymbol(idxByVal.get(val));
    out += run > 1 ? `${run}${sym}` : sym;
    i += run;
  }
  return out;
}

function zellenPacken(z) {
  const palette = [];
  const idxByVal = new Map();
  const zeilen = Object.create(null);
  for (const id of z.personen) {
    const arr = z.zellen[id];
    for (let i = 0; i < arr.length; i += 1) {
      const val = arr[i];
      if (!idxByVal.has(val)) {
        idxByVal.set(val, palette.length);
        palette.push(val);
      }
    }
    zeilen[id] = rleZeilePacken(arr, idxByVal);
  }
  return { version: z.version, von: z.von, bis: z.bis, personen: z.personen, dienste: z.dienste, palette, zeilen: { ...zeilen } };
}

function rleZeileEntpacken(str, erwarteteLaenge, palette) {
  if (typeof str !== "string" || str.length < 1 || str.length > STAND_JSON_BYTES_MAX) return null;
  const out = [];
  let i = 0;
  while (i < str.length) {
    let count = 1;
    const c0 = str.charCodeAt(i);
    if (c0 >= 48 && c0 <= 57) {
      if (c0 === 48) return null;
      let j = i;
      while (j < str.length) {
        const cj = str.charCodeAt(j);
        if (cj < 48 || cj > 57) break;
        j += 1;
        if (j - i > 3) return null;
      }
      if (j >= str.length) return null;
      count = Number(str.slice(i, j));
      if (!Number.isInteger(count) || count < 1 || count > erwarteteLaenge) return null;
      i = j;
    }
    let idx = -1;
    const ch = str[i];
    if (ch === "~") {
      const semi = str.indexOf(";", i + 1);
      if (semi <= i + 1 || semi - (i + 1) > 6) return null;
      const tok = str.slice(i + 1, semi);
      if (!/^[1-9a-z][0-9a-z]*$/.test(tok)) return null;
      idx = Number.parseInt(tok, 36);
      if (!Number.isInteger(idx) || idx < RLE_SYM_LEN) return null;
      i = semi + 1;
    } else {
      idx = RLE_SYM.indexOf(ch);
      if (idx < 0) return null;
      i += 1;
    }
    if (idx >= palette.length || out.length + count > erwarteteLaenge) return null;
    const val = palette[idx];
    for (let r = 0; r < count; r += 1) out.push(val);
  }
  return out.length === erwarteteLaenge ? out : null;
}

function zellenEntpacken(raw) {
  if (!istObj(raw) || Object.keys(raw).sort().join("|") !== RLE_KEYS.join("|")) return null;
  if (!istTag(raw.von) || !istTag(raw.bis) || raw.bis < raw.von) return null;
  const n = tageAnzahl(raw);
  if (n < 1 || n > AENDERUNGEN_GRENZEN.tage) return null;
  if (!Array.isArray(raw.personen) || raw.personen.length > AENDERUNGEN_GRENZEN.personen) return null;
  if (raw.personen.length * n > STAND_ZELLEN_VOLL_MAX) return null;
  if (!Array.isArray(raw.palette) || raw.palette.length > STAND_ZELLEN_VOLL_MAX) return null;
  if (!raw.palette.every((x) => typeof x === "string" && x.length <= 64)) return null;
  if (!istObj(raw.zeilen) || Object.keys(raw.zeilen).length !== raw.personen.length) return null;
  const gesehen = new Set();
  const zellen = {};
  for (const id of raw.personen) {
    if (typeof id !== "string" || id.length === 0 || id.length > 64 || gesehen.has(id) || !hatEigen(raw.zeilen, id)) return null;
    gesehen.add(id);
    const arr = rleZeileEntpacken(raw.zeilen[id], n, raw.palette);
    if (!arr) return null;
    Object.defineProperty(zellen, id, { value: arr, enumerable: true, writable: true, configurable: true });
  }
  const entpackt = { version: raw.version, von: raw.von, bis: raw.bis, personen: raw.personen, zellen, dienste: raw.dienste };
  return zellenGueltig(entpackt) ? entpackt : null;
}

const jsonBytes = (wert) => TEXT_ENCODER.encode(JSON.stringify(wert)).length;

/**
 * Liest den gespeicherten Stand `{ zellen, am }` — oder null (nichts da, abgelaufen, beschädigt, fremd: anderer Raum, andere Person, anderer Betrieb, ungültige Art). Lesefehler der Ablage gehen nach oben.
 * @param {{ get: Function }} store
 * @param {{ raum: string, person: string, betrieb: string|number, art: "voll"|"eigen" }} k
 * @param {number} [jetzt] Epoch-ms (Vorgabe: Date.now(); der Aufrufer reicht ihn in Tests ein)
 */
export async function standLesen(store, k, jetzt = Date.now()) {
  if (!kopfOk(k)) return null;
  let d;
  try { d = await store.get(standSchluessel(k.raum, k.person), { type: "json" }); }
  catch (e) { if (e && (e.name === "SyntaxError")) return null; throw e; }
  if (!istObj(d) || d.v !== STAND_VERSION) return null;
  if (d.raum !== k.raum || d.person !== String(k.person) || String(d.betrieb) !== String(k.betrieb) || d.art !== k.art) return null;
  const am = typeof d.am === "string" ? Date.parse(d.am) : NaN;
  if (!Number.isFinite(am) || am > jetzt + TAG_MS || jetzt - am > STAND_FRIST_TAGE * TAG_MS) return null;
  let zellen;
  if (d.kodierung === undefined) {
    if (!zellenGueltig(d.zellen)) return null;
    zellen = d.zellen;
  } else if (d.kodierung === STAND_KODIERUNG_RLE && k.art === "voll") {
    zellen = zellenEntpacken(d.zellen);
    if (!zellen) return null;
  } else {
    return null;
  }
  /* Art „eigen“: nur die eigene Person darf im Eintrag stehen (Verteidigung gegen einen untergeschobenen Eintrag). */
  if (k.art === "eigen" && !eigenOk(k.person, zellen)) return null;
  return { zellen, am: new Date(am).toISOString() };
}

/**
 * Schreibt den Stand der Person (ersetzt den bisherigen). Gibt false zurück, wenn der Stand nicht abgelegt wird (ungültig/zu groß).
 * @returns {Promise<boolean>}
 */
export async function standSchreiben(store, k, zellen, jetzt = Date.now()) {
  if (!kopfOk(k) || !zellenGueltig(zellen) || !Number.isFinite(jetzt)) return false;
  const anzahl = zellenAnzahl(zellen);
  if (k.art === "eigen") {
    if (!eigenOk(k.person, zellen)) return false;
  } else if (zellen.personen.length > AENDERUNGEN_GRENZEN.personen || anzahl > STAND_ZELLEN_VOLL_MAX) {
    return false;
  }
  const basis = {
    v: STAND_VERSION, raum: k.raum, person: String(k.person), betrieb: String(k.betrieb), art: k.art,
    am: new Date(jetzt).toISOString(),
  };
  let eintrag = k.art === "voll" && anzahl > STAND_ZELLEN_MAX
    ? { ...basis, kodierung: STAND_KODIERUNG_RLE, zellen: zellenPacken(zellen) }
    : { ...basis, zellen };
  let bytes = jsonBytes(eintrag);
  if (k.art === "voll" && eintrag.kodierung === undefined && bytes > STAND_JSON_BYTES_MAX) {
    eintrag = { ...basis, kodierung: STAND_KODIERUNG_RLE, zellen: zellenPacken(zellen) };
    bytes = jsonBytes(eintrag);
  }
  if (bytes > STAND_JSON_BYTES_MAX) return false;
  await store.setJSON(standSchluessel(k.raum, k.person), eintrag);
  return true;
}

/**
 * Auskunft nach Art. 15 DSGVO: der eigene Eintrag ohne Zellen (nur Art und Zeit des Merkens, Ablaufzeit), oder null (nichts da,
 * abgelaufen, beschädigt, fremd: anderer Raum, andere Person, anderer Betrieb, ungültige Art). Lesefehler der Ablage gehen nach oben. Der Aufrufer fragt nur den Eintrag der eigenen Sitzung.
 * @returns {Promise<{ art: string, gemerktAm: string, loeschtSpaetestensAm: string } | null>}
 */
export async function standFuerAuskunft(store, raum, person, betrieb, jetzt = Date.now()) {
  let d;
  try { d = await store.get(standSchluessel(raum, person), { type: "json" }); }
  catch (e) { if (e && (e.name === "SyntaxError")) return null; throw e; }
  if (!istObj(d) || d.v !== STAND_VERSION || d.raum !== raum || d.person !== String(person) || String(d.betrieb) !== String(betrieb) || !STAND_ARTEN.includes(d.art)) return null;
  const am = typeof d.am === "string" ? Date.parse(d.am) : NaN;
  if (!Number.isFinite(am) || am > jetzt + TAG_MS || jetzt - am > STAND_FRIST_TAGE * TAG_MS) return null;
  return { art: d.art, gemerktAm: new Date(am).toISOString(), loeschtSpaetestensAm: new Date(am + STAND_FRIST_TAGE * TAG_MS).toISOString() };
}

export async function standLoeschen(store, raum, person) { await store.delete(standSchluessel(raum, person)); }

/**
 * Räumt den Stand einer Person ab, die gelöscht oder anonymisiert wird (Art. 17 DSGVO): nur ein Eintrag dieses Betriebs oder ein
 * unlesbarer; der Eintrag eines anderen Betriebs mit gleicher Personenkennung bleibt. Ein Fehler hält die Löschung der Person nicht
 * auf (der tägliche Aufräumlauf fängt den Rest, spätestens nach STAND_FRIST_TAGE); er wird nicht verschluckt, sondern als false gemeldet.
 * @returns {Promise<boolean>} true, wenn nichts mehr zu dieser Person und diesem Betrieb liegt
 */
export async function standEntfernen(store, raum, person, betrieb) {
  const schluessel = standSchluessel(raum, person);
  try {
    let d, unlesbar = false;
    try { d = await store.get(schluessel, { type: "json" }); }
    catch (e) { if (e && e.name === "SyntaxError") unlesbar = true; else return false; }
    if (!unlesbar && (d === null || d === undefined)) return true;
    if (!unlesbar && istObj(d) && d.v === STAND_VERSION && String(d.betrieb) !== String(betrieb)) return true;
    await store.delete(schluessel);
    return true;
  } catch { return false; }
}

/**
 * Entfernt abgelaufene oder unlesbare Einträge (eines Raums oder, ohne Raum, aller). Löscht nur erfolgreich Gelesenes, das
 * abgelaufen oder beschädigt ist; ein Lesefehler wird gezählt, löscht nie.
 * @returns {Promise<{ geprueft: number, geloescht: number, fehler: number }>}
 */
export async function standBereinigen(store, raum = null, jetzt = Date.now()) {
  const r = { geprueft: 0, geloescht: 0, fehler: 0 };
  const { blobs } = await store.list({ prefix: raum === null ? "aenderungsstand:" : standPraefix(raum) });
  for (const b of blobs) {
    r.geprueft++;
    let d;
    try { d = await store.get(b.key, { type: "json" }); } catch (e) { if (e && e.name === "SyntaxError") d = undefined; else { r.fehler++; continue; } }
    const am = istObj(d) && typeof d.am === "string" ? Date.parse(d.am) : NaN;
    if (Number.isFinite(am) && jetzt - am <= STAND_FRIST_TAGE * TAG_MS) continue;
    try { await store.delete(b.key); r.geloescht++; } catch { r.fehler++; }
  }
  return r;
}
