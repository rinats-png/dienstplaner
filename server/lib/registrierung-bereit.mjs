/* ==========================================================================
   FREISCHALT-PRÜFUNG DER ÖFFENTLICHEN REGISTRIERUNG (W6f)

   Liest nur. Je Punkt ja/nein mit einem Satz — nie ein Wert aus der
   Umgebung (nur gesetzt/ungesetzt) und nie ein Schlüssel, Code oder eine
   Adresse. Aufruf: werkzeug/registrierung-bereit.mjs (im Bild per
   `docker exec … node /app/werkzeug/registrierung-bereit.mjs`).

   Den Schalter CENTRIC_PUBLIC_REGISTRATION legt der Betreiber um, nicht
   dieses Modul; sein Stand ist nur Auskunft.
   ========================================================================== */
import { smtpStatus } from "./post-smtp.mjs";
import { verwalterListe } from "./verwalter.mjs";
import { alleKontenStreng } from "./konten.mjs";
import { zweifaktorStand } from "./zweifaktor.mjs";
import { betreiberZweifaktorId, betreiberPflicht } from "./betreiber-zweifaktor.mjs";
import { kontoTestbetriebeJeTag, KONTO_TESTBETRIEBE_JE_TAG } from "./provisionierung.mjs";
import { freigegebenerStand } from "./einwilligung.mjs";
import { unbestaetigtLoeschenTage, UNBESTAETIGT_LOESCHEN_TAGE } from "./accounts.mjs";

/** Höchstalter aktiver Verwalterschlüssel und Betreibercodes (Tage seit `angelegt`) — sonst erneuern. */
export const ZUGANG_HOECHSTALTER_TAGE = 90;
/** Der tägliche Lauf gilt als aktiv, wenn sein letzter Vermerk höchstens so alt ist. */
export const ABLAUF_HOECHSTALTER_STUNDEN = 26;

const gesetzt = (env, n) => !!String(env[n] ?? "").trim();
const TAG_MS = 86400000;

/** Funktioniert der Mailweg? SMTP konfiguriert, oder Resend mit eigener (nicht Sandbox-)Absenderadresse. Nur ja/nein. */
export function mailwegBereit(env = process.env) {
  const absender = String(env.CENTRIC_ABSENDER ?? "").trim();
  const sandbox = /@resend\.dev>?$/i.test(absender);
  return smtpStatus(env) === "konfiguriert" || (gesetzt(env, "RESEND_API_KEY") && !!absender && !sandbox);
}

const alt = (angelegt, grenzeMs) => !Number.isFinite(Date.parse(angelegt)) || Date.parse(angelegt) < grenzeMs;

/**
 * @param {any} store Ablage „centric“
 * @param {{env?: Record<string, string|undefined>, jetzt?: number, erneuertAb?: string|null}} [o]
 *   erneuertAb: JJJJ-MM-TT — aktive Zugänge, die davor angelegt wurden, gelten als nicht erneuert.
 * @returns {Promise<{bereit: boolean, punkte: {id: string, ok: boolean, text: string}[]}>}
 */
export async function registrierungBereit(store, { env = process.env, jetzt = Date.now(), erneuertAb = null } = {}) {
  const punkte = [];
  const p = (id, ok, text) => punkte.push({ id, ok: !!ok, text });
  const ab = erneuertAb && /^\d{4}-\d{2}-\d{2}$/.test(erneuertAb) ? Date.parse(`${erneuertAb}T00:00:00Z`) : null;
  const grenzeAlt = Math.max(jetzt - ZUGANG_HOECHSTALTER_TAGE * TAG_MS, ab ?? -Infinity);
  const altText = `älter als ${ZUGANG_HOECHSTALTER_TAGE} Tage${ab !== null ? ` oder vor ${erneuertAb}` : ""}`;

  /* Auskunft, kein Hindernis. */
  p("schalter", true, `CENTRIC_PUBLIC_REGISTRATION ist ${env.CENTRIC_PUBLIC_REGISTRATION === "true" ? "an" : "aus"} (Auskunft)`);

  p("mailweg", mailwegBereit(env), "Mailweg konfiguriert (SMTP, oder RESEND_API_KEY mit eigener Absenderadresse)");
  p("pfeffer", gesetzt(env, "CENTRIC_PFEFFER"), "CENTRIC_PFEFFER gesetzt");
  p("basis", gesetzt(env, "CENTRIC_BASIS"), "CENTRIC_BASIS gesetzt (Links in den Mails)");

  const g = kontoTestbetriebeJeTag(env);
  p("grenze-testbetriebe", g >= 0 && g <= KONTO_TESTBETRIEBE_JE_TAG,
    `Konto-Testbetriebe je Tag wirksam ${g} (höchstens ${KONTO_TESTBETRIEBE_JE_TAG}; CENTRIC_KONTO_TESTBETRIEBE_JE_TAG `
    + `${gesetzt(env, "CENTRIC_KONTO_TESTBETRIEBE_JE_TAG") ? "gesetzt" : "ungesetzt"})`);
  const freiStand = freigegebenerStand();
  /* SELBSTSTART-1: Ohne freigegebenen Rechtstextstand ist die öffentliche Anlage geschlossen (einwilligung.mjs).
     W28: Ein vorläufiger Demo-Stand ist keine Rechtsfreigabe und wird an `env` statt globalem `process.env` gemessen. */
  p("rechtstexte", freiStand !== null,
    "Rechtstextstand freigegeben (FREIGEGEBENER_STAND in server/lib/einwilligung.mjs; ohne ihn bleibt die öffentliche Anlage geschlossen)");
  /* Auskunft, kein Hindernis (B1): gilt der vorläufige Demo-Stand statt eines freigegebenen Rechtstextstands? */
  const demoAktiv = freiStand === null && env.CENTRIC_DEMO_REGISTRIERUNG === "true";
  p("demo-stand", true, `Demo-Registrierung (CENTRIC_DEMO_REGISTRIERUNG) ${demoAktiv ? "an: es gelten die vorläufigen Demotexte, keine Rechtsfreigabe" : "aus"} (Auskunft)`);
  const f = unbestaetigtLoeschenTage(env);
  p("frist-unbestaetigt", f >= 1 && f <= UNBESTAETIGT_LOESCHEN_TAGE,
    `Unbestätigte Konten werden nach ${f} Tagen gelöscht (höchstens ${UNBESTAETIGT_LOESCHEN_TAGE}; `
    + `CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE ${gesetzt(env, "CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE") ? "gesetzt" : "ungesetzt"})`);

  /* Ablaufjob: eingeschaltet und zuletzt gelaufen. */
  const aus = String(env.CENTRIC_AUFRAEUMEN ?? "an").trim().toLowerCase() === "aus";
  let letzter = null;
  try { letzter = await store.get("aufraeumen:letzter", { type: "json" }); } catch { letzter = null; }
  const zuletzt = letzter && Number.isFinite(Date.parse(letzter.zeit)) ? Date.parse(letzter.zeit) : null;
  p("ablaufjob", !aus && zuletzt !== null && jetzt - zuletzt <= ABLAUF_HOECHSTALTER_STUNDEN * 3600000,
    aus ? "Ablaufjob (täglicher Aufräumlauf) abgeschaltet (CENTRIC_AUFRAEUMEN=aus)"
      : `Ablaufjob (täglicher Aufräumlauf) an und in den letzten ${ABLAUF_HOECHSTALTER_STUNDEN} Stunden gelaufen`
        + `${zuletzt === null ? " — kein Vermerk" : ""}`);

  p("ursprungsschluessel", !gesetzt(env, "CENTRIC_ADMIN"), "CENTRIC_ADMIN nicht gesetzt (Ursprungsschlüssel ohne zweiten Faktor)");
  p("betreiber-pflicht", betreiberPflicht(env), "Zweiter Faktor für Betreibercodes ist Pflicht (NODE_ENV=production)");

  /* Verwalterschlüssel: aktive mit Faktor und nicht zu alt. */
  try {
    const { blobs } = await store.list({ prefix: "verwalter:" });
    if (!Array.isArray(blobs)) throw new Error("Liste");
    const liste = await verwalterListe(store);
    if (liste.length < blobs.length) throw new Error("unlesbar");
    const aktiv = liste.filter((v) => !v.gesperrt && !v.abgelaufen);
    const ohne = aktiv.filter((v) => !v.zweifaktor).length;
    const zuAlt = aktiv.filter((v) => alt(v.angelegt, grenzeAlt)).length;
    p("verwalter", ohne === 0 && zuAlt === 0,
      `Verwalterschlüssel: ${aktiv.length} aktiv, ${ohne} ohne zweiten Faktor, ${zuAlt} ${altText}`);
  } catch {
    p("verwalter", false, "Verwalterschlüssel: nicht prüfbar (Ablage nicht lesbar)");
  }

  /* Betreibercodes: aktive (nicht gesperrt, nicht abgelaufen, nicht ersetzt) mit Faktor — am Code oder an einem
     Vorgänger der Ersetzungskette (betreiber-zweifaktor.mjs) — und nicht zu alt. */
  try {
    const konten = await alleKontenStreng(store);
    const betreiber = Object.entries(konten).filter(([, k]) => k && k.rolle === "betreiber");
    const vorgaenger = new Map();
    for (const [schl, k] of betreiber)
      if (typeof k.ersetztDurch === "string" && k.ersetztDurch) vorgaenger.set(k.ersetztDurch, [...(vorgaenger.get(k.ersetztDurch) || []), schl]);
    const aktiv = betreiber.filter(([, k]) => !k.gesperrt && !k.ersetztDurch
      && !(k.laeuftAb && Date.parse(k.laeuftAb) < jetzt));
    let ohne = 0, zuAlt = 0;
    for (const [schl, k] of aktiv) {
      const kette = [schl];
      for (let i = 0; i < kette.length && kette.length < 6; i++) for (const v of vorgaenger.get(kette[i]) || []) if (!kette.includes(v)) kette.push(v);
      let mit = false;
      for (const s of kette) if ((await zweifaktorStand(store, betreiberZweifaktorId(s))).aktiv) { mit = true; break; }
      if (!mit) ohne++;
      if (alt(k.angelegt, grenzeAlt)) zuAlt++;
    }
    p("betreiber", ohne === 0 && zuAlt === 0,
      `Betreibercodes: ${aktiv.length} aktiv, ${ohne} ohne zweiten Faktor, ${zuAlt} ${altText}`);
  } catch {
    p("betreiber", false, "Betreibercodes: nicht prüfbar (Ablage nicht lesbar)");
  }

  return { bereit: punkte.every((x) => x.ok), punkte };
}
