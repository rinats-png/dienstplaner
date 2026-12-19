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
   - Größe: höchstens STAND_ZELLEN_MAX Zellen je Eintrag (sonst wird nichts geschrieben).

   Der Speicher wird eingereicht (`store` mit get/setJSON/delete/list, im Betrieb getStore("centric")); dieses Modul
   importiert die Ablage nicht. Kein Netz, keine Umgebungsvariable.
   ========================================================================== */
import { zellenGueltig, AENDERUNGEN_GRENZEN } from "./engine/aenderungen.mjs";

export const STAND_VERSION = 1;
export const STAND_FRIST_TAGE = 60;
export const STAND_ZELLEN_MAX = 30000;
export const STAND_ARTEN = Object.freeze(["voll", "eigen"]);
const TAG_MS = 86400_000;

const enc = (x) => encodeURIComponent(String(x));
export const standSchluessel = (raum, person) => `aenderungsstand:${enc(raum)}:${enc(person)}`;
export const standPraefix = (raum) => `aenderungsstand:${enc(raum)}:`;
const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const nichtLeer = (x) => typeof x === "string" && x.length > 0 && x.length <= 200;

const kopfOk = (k) => istObj(k) && nichtLeer(k.raum) && nichtLeer(k.person) && k.betrieb !== undefined && k.betrieb !== null
  && String(k.betrieb).length > 0 && String(k.betrieb).length <= 200 && STAND_ARTEN.includes(k.art);

const zellenAnzahl = (z) => z.personen.length * (Math.round((Date.parse(`${z.bis}T00:00:00Z`) - Date.parse(`${z.von}T00:00:00Z`)) / TAG_MS) + 1);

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
  if (!zellenGueltig(d.zellen)) return null;
  /* Art „eigen“: nur die eigene Person darf im Eintrag stehen (Verteidigung gegen einen untergeschobenen Eintrag). */
  if (k.art === "eigen" && !(d.zellen.personen.length <= 1 && d.zellen.personen.every((id) => id === String(k.person)))) return null;
  return { zellen: d.zellen, am: new Date(am).toISOString() };
}

/**
 * Schreibt den Stand der Person (ersetzt den bisherigen). Gibt false zurück, wenn der Stand nicht abgelegt wird (ungültig/zu groß).
 * @returns {Promise<boolean>}
 */
export async function standSchreiben(store, k, zellen, jetzt = Date.now()) {
  if (!kopfOk(k) || !zellenGueltig(zellen) || !Number.isFinite(jetzt)) return false;
  if (zellen.personen.length > AENDERUNGEN_GRENZEN.personen || zellenAnzahl(zellen) > STAND_ZELLEN_MAX) return false;
  if (k.art === "eigen" && !(zellen.personen.length <= 1 && zellen.personen.every((id) => id === String(k.person)))) return false;
  await store.setJSON(standSchluessel(k.raum, k.person), {
    v: STAND_VERSION, raum: k.raum, person: String(k.person), betrieb: String(k.betrieb), art: k.art,
    am: new Date(jetzt).toISOString(), zellen,
  });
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
