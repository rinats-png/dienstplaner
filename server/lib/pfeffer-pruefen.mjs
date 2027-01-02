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

import { createDecipheriv, createHash, hkdfSync, timingSafeEqual } from "node:crypto";
import { pfefferAltPruefen } from "./umgebung.mjs";

const VORSATZ = "zweifaktor:";
/** Höchstzahl gelesener Einträge: eine passende Kapsel genügt, eine ganze Ablage muss nicht durchsucht werden. */
const HOECHSTENS = 500;

/** Wie schluesselAusPfeffer in server/lib/zweifaktor.mjs — mit dem übergebenen Pfeffer statt process.env. */
const schluessel = (pfeffer) => Buffer.from(hkdfSync("sha256", Buffer.from(pfeffer), Buffer.from("centric-zweifaktor"),
  Buffer.from("totp-geheimnis-v1"), 32));

/** Öffnet die Kapsel? (nur ja/nein; der Klartext wird sofort verworfen) */
function oeffnet(s, kapsel, id) {
  if (!kapsel || typeof kapsel !== "object" || (kapsel.v !== 1 && kapsel.v !== 2)) return null;
  if (typeof kapsel.iv !== "string" || typeof kapsel.tag !== "string" || typeof kapsel.daten !== "string") return null;
  /** @type {Buffer | null} */
  let p1 = null;
  /** @type {Buffer | null} */
  let p2 = null;
  try {
    const d = createDecipheriv("aes-256-gcm", s, Buffer.from(kapsel.iv, "base64"));
    if (kapsel.v === 2) d.setAAD(Buffer.from(`zweifaktor:${id}`));
    d.setAuthTag(Buffer.from(kapsel.tag, "base64"));
    p1 = d.update(Buffer.from(kapsel.daten, "base64"));
    p2 = d.final();
    return true;
  } catch { return false; }
  finally {
    if (p1) p1.fill(0);
    if (p2) p2.fill(0);
  }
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

/**
 * Prüft 100 % aller `zweifaktor:*`-Kapseln (inkl. `wechsel.geheimnis`) — ohne
 * 500er-Kappung und ohne Abbruch beim ersten Treffer. Rein lesend; Klartexte
 * und der abgeleitete AES-Schlüssel werden sofort genullt und verlassen diese
 * Funktion nie.
 *
 * Hinweis zu `pfade`: Enthält rohe `zweifaktor:<id>`-Schlüsselpfade für interne
 * Auswertung — darf nicht ungefiltert in Logs oder CLI-Ausgaben erscheinen.
 *
 * @param {any} store Ablage „centric“ (get, list)
 * @param {string} pfeffer
 * @returns {Promise<{
 *   bestanden: boolean,
 *   pruefbar: boolean,
 *   gesamt: number,
 *   ok: number,
 *   fehlgeschlagen: number,
 *   lesefehler: number,
 *   eintraege: number,
 *   platzhalter: number,
 *   wechselKapseln: number,
 *   versionen: { v1: number, v2: number, unbekannt: number },
 *   pfade: { ok: string[], fehlgeschlagen: string[] },
 *   text?: string,
 * }>}
 */
export async function pfefferAllePruefen(store, pfeffer) {
  const versionen = { v1: 0, v2: 0, unbekannt: 0 };
  /** @type {{ ok: string[], fehlgeschlagen: string[] }} */
  const pfade = { ok: [], fehlgeschlagen: [] };
  const leerErgebnis = (text) => ({
    bestanden: false,
    pruefbar: false,
    gesamt: 0,
    ok: 0,
    fehlgeschlagen: 0,
    lesefehler: 0,
    eintraege: 0,
    platzhalter: 0,
    wechselKapseln: 0,
    versionen,
    pfade,
    text,
  });
  if (typeof pfeffer !== "string" || !pfeffer || /[\r\n\0]/.test(pfeffer)) {
    return leerErgebnis("Pfeffer fehlt oder enthält unzulässige Steuerzeichen.");
  }
  const s = schluessel(pfeffer);
  try {
    let liste;
    try { liste = await store.list({ prefix: VORSATZ }); }
    catch { return leerErgebnis("Ablage nicht lesbar — vollständige Kapselprüfung abgebrochen."); }
    const keys = ((liste && liste.blobs) || [])
      .map((b) => b && b.key)
      .filter((k) => typeof k === "string" && k.startsWith(VORSATZ))
      .sort();

    let gesamt = 0;
    let ok = 0;
    let fehlgeschlagen = 0;
    let lesefehler = 0;
    let eintraege = 0;
    let platzhalter = 0;
    let wechselKapseln = 0;

    for (const key of keys) {
      eintraege++;
      let e;
      try { e = await store.get(key, { type: "json" }); }
      catch {
        lesefehler++;
        pfade.fehlgeschlagen.push(key);
        continue;
      }
      if (e === null || e === undefined) continue;
      if (typeof e !== "object" || Array.isArray(e)) {
        gesamt++;
        fehlgeschlagen++;
        versionen.unbekannt++;
        pfade.fehlgeschlagen.push(key);
        continue;
      }
      const id = key.slice(VORSATZ.length);
      let hatKapsel = false;
      /** @type {Array<[string, any]>} */
      const teile = [["geheimnis", e.geheimnis]];
      if (e.wechsel !== undefined && e.wechsel !== null) {
        if (typeof e.wechsel !== "object" || Array.isArray(e.wechsel)) {
          hatKapsel = true;
          gesamt++;
          fehlgeschlagen++;
          wechselKapseln++;
          versionen.unbekannt++;
          pfade.fehlgeschlagen.push(`${key}#wechsel`);
        } else if (e.wechsel.geheimnis !== undefined && e.wechsel.geheimnis !== null) {
          wechselKapseln++;
          teile.push(["wechsel.geheimnis", e.wechsel.geheimnis]);
        }
      }
      for (const [feld, kapsel] of teile) {
        if (kapsel === null || kapsel === undefined) continue;
        hatKapsel = true;
        gesamt++;
        if (kapsel && typeof kapsel === "object" && kapsel.v === 1) versionen.v1++;
        else if (kapsel && typeof kapsel === "object" && kapsel.v === 2) versionen.v2++;
        else versionen.unbekannt++;
        const pfad = `${key}#${feld}`;
        const r = oeffnet(s, kapsel, id);
        if (r === true) {
          ok++;
          pfade.ok.push(pfad);
        } else {
          fehlgeschlagen++;
          pfade.fehlgeschlagen.push(pfad);
        }
      }
      if (!hatKapsel) platzhalter++;
    }

    const pruefbar = gesamt > 0;
    const bestanden = fehlgeschlagen === 0 && lesefehler === 0;
    const aus = {
      bestanden,
      pruefbar,
      gesamt,
      ok,
      fehlgeschlagen,
      lesefehler,
      eintraege,
      platzhalter,
      wechselKapseln,
      versionen,
      pfade,
    };
    if (!bestanden) {
      return {
        ...aus,
        text: `Vollständige Kapselprüfung fehlgeschlagen: ${fehlgeschlagen} von ${gesamt} Kapsel(n) nicht prüfbar`
          + (lesefehler ? `, ${lesefehler} Lesefehler` : "") + ".",
      };
    }
    return aus;
  } finally {
    s.fill(0);
  }
}

function gleichFest(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Rein lesender Rückfall-Pfeffer für OP-13 PR-3 (`dual-uebergang`).
 * - Ist `CENTRIC_PFEFFER_ALT` nicht gesetzt: liefert `null` (0 Änderung, 0 Regression).
 * - Ist `CENTRIC_PFEFFER_ALT` explizit gesetzt: prüft Gültigkeit und Verschiedenheit zu `CENTRIC_PFEFFER`
 *   und wirft fail-closed bei Fehlkonfiguration.
 * **Niemals für Schreibvorgänge verwenden** — alle Schreibpfade nutzen strikt ausschließlich `CENTRIC_PFEFFER`.
 * @param {Record<string, string|undefined>} [env]
 * @returns {string|null}
 */
export function pfefferAltFuerLesen(env = process.env) {
  const r = pfefferAltPruefen(env);
  if (!r.aktiv) return null;
  if (!r.ok) throw new Error(r.fehler || "CENTRIC_PFEFFER_ALT ist ungültig.");
  return r.wert;
}

/**
 * Gibt die zulässigen Lesekandidaten in Prioritätsreihenfolge zurück: `[aktiv]` (ohne `CENTRIC_PFEFFER_ALT`)
 * bzw. `[aktiv, alt]` (nur bei gültig gesetztem `CENTRIC_PFEFFER_ALT`). Wirft fail-closed bei
 * ungültigem oder mit `CENTRIC_PFEFFER` identischem `CENTRIC_PFEFFER_ALT`.
 * @param {Record<string, string|undefined>} [env]
 * @returns {string[]}
 */
export function pfefferLesekandidaten(env = process.env) {
  const alt = pfefferAltFuerLesen(env);
  const aktiv = env && typeof env.CENTRIC_PFEFFER === "string" && env.CENTRIC_PFEFFER.trim() !== ""
    ? env.CENTRIC_PFEFFER
    : null;
  if (!aktiv) return [];
  return alt !== null ? [aktiv, alt] : [aktiv];
}

/**
 * Rein lesende HMAC-/Prüfwert-Verifikation mit optionalem Übergangs-Rückfall auf `CENTRIC_PFEFFER_ALT`.
 * Vergleicht zeitkonstant über SHA-256. Prüft immer zuerst den aktiven `CENTRIC_PFEFFER`; nur bei Nicht-Treffer
 * und explizit gesetztem `CENTRIC_PFEFFER_ALT` wird der Alt-Pfeffer lesend gegengeprüft.
 * @param {unknown} wert gespeicherter Prüfwert
 * @param {(pfeffer: string) => (string|null|undefined)} berechne berechnet den erwarteten Wert für einen Pfeffer
 * @param {Record<string, string|undefined>} [env]
 * @returns {{ ok: boolean, quelle: "aktiv"|"alt"|null }}
 */
export function hmacMitUebergang(wert, berechne, env = process.env) {
  const alt = pfefferAltFuerLesen(env);
  if (typeof wert !== "string" || !wert || typeof berechne !== "function") {
    return { ok: false, quelle: null };
  }
  const aktiv = env && typeof env.CENTRIC_PFEFFER === "string" && env.CENTRIC_PFEFFER.trim() !== ""
    ? env.CENTRIC_PFEFFER
    : null;
  if (aktiv !== null) {
    const sollAktiv = berechne(aktiv);
    if (typeof sollAktiv === "string" && gleichFest(wert, sollAktiv)) {
      return { ok: true, quelle: "aktiv" };
    }
  }
  if (alt !== null) {
    const sollAlt = berechne(alt);
    if (typeof sollAlt === "string" && gleichFest(wert, sollAlt)) {
      return { ok: true, quelle: "alt" };
    }
  }
  return { ok: false, quelle: null };
}

/**
 * Wie `pfefferAllePruefen`, prüft jedoch im OP-13-PR-3-Übergang (`dual-uebergang`) 100 % aller
 * `zweifaktor:*`-Kapseln (inkl. `wechsel.geheimnis`, ohne 500er-Kappung) gegen den aktiven `pfeffer`
 * und — nur falls explizit übergeben bzw. `CENTRIC_PFEFFER_ALT` gültig gesetzt — lesend rückfallweise
 * gegen `altPfeffer`. Beiden Schlüsseln identisch oder ungültig: fail-closed Fehlerergebnis.
 * Beide abgeleiteten AES-Schlüssel und sämtliche Klartexte werden in `finally` genullt.
 *
 * @param {any} store Ablage „centric“ (get, list)
 * @param {string} pfeffer aktiver `CENTRIC_PFEFFER`
 * @param {string|null} [altPfeffer] optionaler `CENTRIC_PFEFFER_ALT` (nur lesen)
 */
export async function pfefferAllePruefenMitUebergang(store, pfeffer, altPfeffer = undefined) {
  const versionen = { v1: 0, v2: 0, unbekannt: 0 };
  /** @type {{ ok: string[], okAktiv: string[], okAlt: string[], fehlgeschlagen: string[] }} */
  const pfade = { ok: [], okAktiv: [], okAlt: [], fehlgeschlagen: [] };
  const leerErgebnis = (text) => ({
    bestanden: false,
    pruefbar: false,
    gesamt: 0,
    ok: 0,
    okAktiv: 0,
    okAlt: 0,
    fehlgeschlagen: 0,
    lesefehler: 0,
    eintraege: 0,
    platzhalter: 0,
    wechselKapseln: 0,
    versionen,
    pfade,
    text,
  });

  /** @type {string|null} */
  let altWert = null;
  if (altPfeffer === undefined) {
    try { altWert = pfefferAltFuerLesen(); }
    catch (e) { return leerErgebnis(e instanceof Error ? e.message : "CENTRIC_PFEFFER_ALT ist ungültig."); }
  } else if (altPfeffer !== null) {
    altWert = altPfeffer;
  }

  if (typeof pfeffer !== "string" || !pfeffer || pfeffer.trim() !== pfeffer || /[\r\n\0]/.test(pfeffer)) {
    return leerErgebnis("Pfeffer fehlt oder enthält unzulässige Steuer- oder Rand-Leerzeichen.");
  }
  if (altWert !== null) {
    if (typeof altWert !== "string" || !altWert || altWert.trim() !== altWert || /[\r\n\0]/.test(altWert)) {
      return leerErgebnis("CENTRIC_PFEFFER_ALT ist leer oder enthält unzulässige Steuer- oder Rand-Leerzeichen.");
    }
    if (gleichFest(pfeffer, altWert)) {
      return leerErgebnis("CENTRIC_PFEFFER_ALT darf nicht mit CENTRIC_PFEFFER übereinstimmen.");
    }
  }

  const sAktiv = schluessel(pfeffer);
  const sAlt = altWert !== null ? schluessel(altWert) : null;
  try {
    let liste;
    try { liste = await store.list({ prefix: VORSATZ }); }
    catch { return leerErgebnis("Ablage nicht lesbar — vollständige Kapselprüfung abgebrochen."); }
    const keys = ((liste && liste.blobs) || [])
      .map((b) => b && b.key)
      .filter((k) => typeof k === "string" && k.startsWith(VORSATZ))
      .sort();

    let gesamt = 0;
    let ok = 0;
    let okAktiv = 0;
    let okAlt = 0;
    let fehlgeschlagen = 0;
    let lesefehler = 0;
    let eintraege = 0;
    let platzhalter = 0;
    let wechselKapseln = 0;

    for (const key of keys) {
      eintraege++;
      let e;
      try { e = await store.get(key, { type: "json" }); }
      catch {
        lesefehler++;
        pfade.fehlgeschlagen.push(key);
        continue;
      }
      if (e === null || e === undefined) continue;
      if (typeof e !== "object" || Array.isArray(e)) {
        gesamt++;
        fehlgeschlagen++;
        versionen.unbekannt++;
        pfade.fehlgeschlagen.push(key);
        continue;
      }
      const id = key.slice(VORSATZ.length);
      let hatKapsel = false;
      /** @type {Array<[string, any]>} */
      const teile = [["geheimnis", e.geheimnis]];
      if (e.wechsel !== undefined && e.wechsel !== null) {
        if (typeof e.wechsel !== "object" || Array.isArray(e.wechsel)) {
          hatKapsel = true;
          gesamt++;
          fehlgeschlagen++;
          wechselKapseln++;
          versionen.unbekannt++;
          pfade.fehlgeschlagen.push(`${key}#wechsel`);
        } else if (e.wechsel.geheimnis !== undefined && e.wechsel.geheimnis !== null) {
          wechselKapseln++;
          teile.push(["wechsel.geheimnis", e.wechsel.geheimnis]);
        }
      }
      for (const [feld, kapsel] of teile) {
        if (kapsel === null || kapsel === undefined) continue;
        hatKapsel = true;
        gesamt++;
        if (kapsel && typeof kapsel === "object" && kapsel.v === 1) versionen.v1++;
        else if (kapsel && typeof kapsel === "object" && kapsel.v === 2) versionen.v2++;
        else versionen.unbekannt++;
        const pfad = `${key}#${feld}`;
        const rAktiv = oeffnet(sAktiv, kapsel, id);
        if (rAktiv === true) {
          ok++;
          okAktiv++;
          pfade.ok.push(pfad);
          pfade.okAktiv.push(pfad);
        } else if (sAlt !== null && oeffnet(sAlt, kapsel, id) === true) {
          ok++;
          okAlt++;
          pfade.ok.push(pfad);
          pfade.okAlt.push(pfad);
        } else {
          fehlgeschlagen++;
          pfade.fehlgeschlagen.push(pfad);
        }
      }
      if (!hatKapsel) platzhalter++;
    }

    const pruefbar = gesamt > 0;
    const bestanden = fehlgeschlagen === 0 && lesefehler === 0;
    const aus = {
      bestanden,
      pruefbar,
      gesamt,
      ok,
      okAktiv,
      okAlt,
      fehlgeschlagen,
      lesefehler,
      eintraege,
      platzhalter,
      wechselKapseln,
      versionen,
      pfade,
    };
    if (!bestanden) {
      return {
        ...aus,
        text: `Vollständige Kapselprüfung fehlgeschlagen: ${fehlgeschlagen} von ${gesamt} Kapsel(n) nicht prüfbar`
          + (lesefehler ? `, ${lesefehler} Lesefehler` : "") + ".",
      };
    }
    return aus;
  } finally {
    sAktiv.fill(0);
    if (sAlt) sAlt.fill(0);
  }
}

/** Hinweiszeile, wenn nicht gegenprüfbar. */
export const NICHT_PRUEFBAR = "HINWEIS: Pfeffer nicht gegenprüfbar (noch kein zweiter Faktor im Betrieb) — er muss genau dem des Servers entsprechen.";
