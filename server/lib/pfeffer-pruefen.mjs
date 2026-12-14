/* ==========================================================================
   PFEFFER GEGENPRÜFEN — für die Betreiberwerkzeuge (Review W13 L-1)

   Liegt unter server/lib/, weil Werkzeuge aus dem Auslieferungsabbild sie laden
   und server/ dort vollständig vorhanden ist.

   Die Werkzeuge kontofaktor-uebergeben, ersteinrichtungscode-neu,
   betreiber-2fa-zuruecksetzen und testbetrieb-anlegen schreiben gepfefferte
   Werte (Faktor-Geheimnisse, Code-Prüfwerte). Ein falscher Pfeffer (Tippfehler,
   andere .env, falsch gequotet) erzeugte Werte, die der Server nie wieder
   prüfen kann — im Notfallweg ein ausgesperrtes Konto.

   Darum prüfen sie VOR dem ersten Schreiben, ob der Pfeffer zum Betrieb passt:
   Jeder vorhandene zweite Faktor (`zweifaktor:<id>` in der Ablage „centric“)
   trägt ein mit dem Pfeffer verschlüsseltes Geheimnis (AES-256-GCM, Schlüssel
   per HKDF aus dem Pfeffer, wie server/lib/zweifaktor.mjs). Das Authentisierungs-
   merkmal von GCM ist der vorhandene Prüfwert: Lässt sich KEINE Kapsel mit dem
   Pfeffer öffnen, obwohl es Kapseln gibt, passt der Pfeffer nicht — Abbruch,
   ohne etwas zu schreiben. Es wird nichts entschlüsselt ausgegeben oder
   behalten, und es wird nichts geschrieben.

   Gibt es noch keine Kapsel (frischer Betrieb ohne jeden Faktor), ist der Pfeffer
   nicht gegenprüfbar: `pruefbar: false` — das Werkzeug läuft weiter und sagt es.
   ========================================================================== */

import { createDecipheriv, hkdfSync } from "node:crypto";

const VORSATZ = "zweifaktor:";
/** Höchstzahl gelesener Einträge: eine passende Kapsel genügt, eine ganze Ablage muss nicht durchsucht werden. */
const HOECHSTENS = 500;

/** Wie schluesselAusPfeffer in server/lib/zweifaktor.mjs — mit dem übergebenen Pfeffer statt process.env. */
const schluessel = (pfeffer) => Buffer.from(hkdfSync("sha256", Buffer.from(pfeffer), Buffer.from("centric-zweifaktor"),
  Buffer.from("totp-geheimnis-v1"), 32));

/** Öffnet die Kapsel? (nur ja/nein; der Klartext wird sofort verworfen) */
function oeffnet(s, kapsel, id) {
  if (!kapsel || typeof kapsel !== "object" || (kapsel.v !== 1 && kapsel.v !== 2)) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", s, Buffer.from(String(kapsel.iv), "base64"));
    if (kapsel.v === 2) d.setAAD(Buffer.from(`zweifaktor:${id}`));
    d.setAuthTag(Buffer.from(String(kapsel.tag), "base64"));
    const klar = Buffer.concat([d.update(Buffer.from(String(kapsel.daten), "base64")), d.final()]);
    klar.fill(0);
    return true;
  } catch { return false; }
}

/**
 * @param {any} store Ablage „centric“ (get, list)
 * @param {string} pfeffer
 * @returns {Promise<{ok: true, pruefbar: boolean} | {ok: false, text: string}>}
 */
export async function pfefferGegenpruefen(store, pfeffer) {
  const falsch = { ok: /** @type {false} */ (false), text: "Pfeffer passt nicht zum Betrieb: Kein vorhandener zweiter Faktor lässt sich "
    + "mit diesem CENTRIC_PFEFFER öffnen. Die .env und ihr Quoting prüfen (BETRIEBSHANDBUCH, Konto-Faktor). Nichts geändert." };
  if (typeof pfeffer !== "string" || !pfeffer) return falsch;
  const s = schluessel(pfeffer);
  let liste;
  try { liste = await store.list({ prefix: VORSATZ }); }
  catch { return { ok: false, text: "Ablage nicht lesbar — der Pfeffer lässt sich nicht gegenprüfen. Nichts geändert." }; }
  const keys = ((liste && liste.blobs) || []).map((b) => b.key).filter((k) => typeof k === "string" && k.startsWith(VORSATZ)).slice(0, HOECHSTENS);
  let kapseln = 0;
  for (const key of keys) {
    let e;
    try { e = await store.get(key, { type: "json" }); } catch { return { ok: false, text: "Ablage nicht lesbar — der Pfeffer lässt sich nicht gegenprüfen. Nichts geändert." }; }
    if (!e || typeof e !== "object") continue;
    const id = key.slice(VORSATZ.length);
    for (const kapsel of [e.geheimnis, e.wechsel && e.wechsel.geheimnis]) {
      const r = oeffnet(s, kapsel, id);
      if (r === null) continue;
      if (r) return { ok: true, pruefbar: true };
      kapseln++;
    }
  }
  return kapseln ? falsch : { ok: true, pruefbar: false };
}

/** Hinweiszeile, wenn nicht gegenprüfbar. */
export const NICHT_PRUEFBAR = "HINWEIS: Pfeffer nicht gegenprüfbar (noch kein zweiter Faktor im Betrieb) — er muss genau dem des Servers entsprechen.";
