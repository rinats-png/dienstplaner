import { bremse, gesamtGrenze, eigeneVermerkeZuruecknehmen, kennung, protokoll } from "../lib/schutz.mjs";
import { sendeMail } from "../lib/post.mjs";
import { adresseGueltig } from "../lib/post-smtp.mjs";
import { mailBrauchbar } from "../lib/adressen.mjs";
import { zuTief } from "../lib/rumpftiefe.mjs";
import { getStore } from "../lib/ablage.mjs";
import { eingangSpeichern } from "../lib/kontakt-eingang.mjs";
import { pruefen, nachrichtBauen, markeAusstellen, markePruefen, markeEinloesen, markeFreigeben,
  quittungAusstellen, quittungEinloesen, bestaetigungMerken, bestaetigungIdempotenz,
  HINWEIS_ERFOLG, HINWEIS_VERSAND, HINWEIS_AUS, HINWEIS_AUSGELASTET, HINWEIS_GESPEICHERT } from "../lib/kontakt.mjs";
import { baueWebsiteMail, kontaktEingangVorlageId } from "../lib/email-design/vorlagen-website.mjs";

/* ==========================================================================
   KONTAKT — öffentlicher Weg für das Formular der Website (E-10)

     GET  /api/kontakt/marke      Zeitmarke ausgeben (lib/kontakt.mjs)
     POST /api/kontakt            Anfrage prüfen und an das Postfach schicken
     POST /api/kontakt/quittung   kurzlebige Einmal-Quittung (M02, 5 Min.) synchron entwerten
     OPTIONS                      Vorabanfrage (CORS) der Website

   Schalter: CENTRIC_KONTAKTFORMULAR, an nur bei genau `true`; sonst 404 vor allem anderen (kein Rumpf, keine
   Bremse, kein Protokoll). Postfach: CENTRIC_KONTAKT_POSTFACH. Ohne Postfach oder ohne Mailweg (nur Trockenlauf)
   landet die Anfrage in der internen Ablage für den Betreiber (lib/kontakt-eingang.mjs) und die Antwort sagt das
   ehrlich (HINWEIS_GESPEICHERT, `zustellung: "gespeichert"`); keine Mail, keine Zustellung an Dritte. Herkunft:
   CENTRIC_KONTAKT_HERKUNFT, kommagetrennt, Vorgabe https://centric-dienstplanung.de. Nur von dort nimmt der Weg
   Anfragen an, und nur dorthin gibt er CORS frei (ohne Cookies, ohne Anmeldedaten). Eine Anfrage ohne Origin
   (kein Browser) wird abgewiesen.

   Missbrauchsschutz ohne Drittdienst: Honigtopf (Feld `website` muss leer sein), Zeitmarke (mindestens drei
   Sekunden, höchstens zwei Stunden alt, HMAC, einmalig), Bremse je Herkunft und insgesamt (schutz.mjs, Art
   `kontakt`). Honigtopf und Zeitmarke verwerfen STILL: Die Antwort gleicht dem Erfolg, damit ein Automat nicht
   lernt, was ihn verraten hat. Je Herkunft gezählt wird jede Anfrage, auch eine verworfene; die Gesamtgrenze zählt
   nur Anfragen, die wirklich versenden würden (Review W13, M-1), damit Müll das Formular nicht für alle sperrt.

   Datensparsam: Mit Mailweg wird nichts gespeichert außer einer Protokollzeile (Art, Herkunftskürzel, Ausgang) in der
   Spur, die der Datenschutzlauf nach 30 Tagen löscht; kein Name, keine Adresse, kein Text auf der Platte. Ohne Mailweg
   liegt die geprüfte Anfrage höchstens 30 Tage in der Ablage des Betreibers (lib/kontakt-eingang.mjs).
   ========================================================================== */

export const kontaktFormularAn = () => process.env.CENTRIC_KONTAKTFORMULAR === "true";
/** Externe Eingangsbestätigung an den Absender: strikt standardmäßig aus (opt-in). */
export const kontaktBestaetigungAn = () => process.env.CENTRIC_KONTAKT_BESTAETIGUNG_AN === "true";

const VORGABE_HERKUNFT = "https://centric-dienstplanung.de";
const RUMPF_MAX = 16 * 1024;

const STEUER = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/; // eslint-disable-line no-control-regex

/** Die erlaubten Herkünfte (Origin), strikt auf reine HTTP(S)-Origins ohne Userinfo/Pfad/Query/Hash normalisiert. */
export function erlaubteHerkuenfte(env = process.env) {
  const roh = String(env.CENTRIC_KONTAKT_HERKUNFT || VORGABE_HERKUNFT);
  const liste = [];
  for (const teil of roh.split(",")) {
    const s = teil.trim().replace(/\/+$/, "");
    if (!s || STEUER.test(s) || /\s/.test(s)) continue;
    let u;
    try { u = new URL(s); } catch { continue; }
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || u.pathname !== "/" || u.search || u.hash) continue;
    if (u.origin.toLowerCase() === s.toLowerCase()) liste.push(u.origin);
  }
  return liste;
}

function corsKopf(origin) {
  return origin ? { "access-control-allow-origin": origin, vary: "Origin" } : { vary: "Origin" };
}

const antwort = (daten, status, origin, kopf = {}) => new Response(daten === null ? null : JSON.stringify(daten), {
  status,
  headers: { ...(daten === null ? {} : { "content-type": "application/json; charset=utf-8" }),
    "cache-control": "no-store", "x-content-type-options": "nosniff", ...corsKopf(origin), ...kopf },
});

async function rumpfLesen(req) {
  const laenge = req.headers.get("content-length");
  if (laenge && Number(laenge) > RUMPF_MAX) return { fehler: 413 };
  let text = "";
  try { text = await req.text(); } catch { text = ""; }
  if (Buffer.byteLength(text, "utf8") > RUMPF_MAX) return { fehler: 413 };
  try {
    const d = JSON.parse(text);
    if (!d || typeof d !== "object" || Array.isArray(d) || zuTief(d)) return { fehler: 400 };
    return { daten: d };
  } catch { return { fehler: 400 }; }
}

/**
 * Der Handler mit austauschbarem Versand: Die Prüfungen geben einen Versand mit, der nur mitschreibt (keine
 * echte Mail). Im Server gilt der vorhandene Mailweg (post.mjs, SMTP/IONOS oder Trockenlauf).
 * @param {{ senden?: typeof sendeMail }} [o]
 */
export function kontaktHandler({ senden = sendeMail } = {}) {
  return async (req) => {
    if (!kontaktFormularAn()) return antwort({ ok: false, fehler: "nicht-verfuegbar" }, 404, null);

    const pfad = new URL(req.url).pathname.replace(/\/+$/, "");
    if (pfad !== "/api/kontakt" && pfad !== "/api/kontakt/marke" && pfad !== "/api/kontakt/quittung") {
      return antwort({ ok: false, fehler: "unbekannter-pfad" }, 404, null);
    }

    /* Herkunft: genau eine der erlaubten. Ohne Origin (kein Browser) oder mit fremder: 403 ohne CORS-Kopf. */
    const roh = req.headers.get("origin");
    const rohNorm = roh && roh === roh.trim() && !STEUER.test(roh) && !/\s/.test(roh) ? roh.replace(/\/+$/, "") : null;
    let origin = rohNorm && erlaubteHerkuenfte().includes(rohNorm) ? rohNorm : null;
    const methode = (req.method || "GET").toUpperCase();
    /* Ein Browser sendet bei einer GLEICHEN-Ursprungs-Anfrage mit GET keinen Origin (Fetch-Standard); das Formular holt
       seine Zeitmarke aber genau so (Caddy reicht /api/kontakt* auf der Hauptdomain durch, Variante A). Dann gilt der vom
       Browser gesetzte, für Seiten nicht fälschbare Kopf Sec-Fetch-Site: same-origin zusammen mit dem Host einer erlaubten
       Herkunft. Nur GET der Marke; ein POST trägt immer einen Origin und wird wie bisher geprüft. */
    if (!origin && !roh && methode === "GET" && req.headers.get("sec-fetch-site") === "same-origin") {
      const hostRoh = String(req.headers.get("host") || "");
      const host = hostRoh && !hostRoh.includes(",") ? hostRoh.trim().toLowerCase() : "";
      origin = host ? (erlaubteHerkuenfte().find((o) => { try { return new URL(o).host.toLowerCase() === host; } catch { return false; } }) || null) : null;
    }

    if (methode === "OPTIONS") {
      return antwort(null, 204, origin, origin ? { "access-control-allow-methods": "GET, POST",
        "access-control-allow-headers": "content-type", "access-control-max-age": "600" } : {});
    }
    if (!origin) return antwort({ ok: false, fehler: "fremde-herkunft" }, 403, null);

    const erwartet = pfad === "/api/kontakt/marke" ? "GET" : "POST";
    if (methode !== erwartet) return antwort({ ok: false, fehler: "methode" }, 405, origin, { allow: erwartet });

    const postfach = String(process.env.CENTRIC_KONTAKT_POSTFACH || "").trim();
    const postfachDa = !STEUER.test(String(process.env.CENTRIC_KONTAKT_POSTFACH || "")) && mailBrauchbar(postfach);

    if (methode === "GET") {
      const marke = markeAusstellen();
      if (!marke) return antwort({ ok: false, fehler: "nicht-eingerichtet", hinweis: HINWEIS_AUS }, 503, origin);
      return antwort({ ok: true, marke }, 200, origin);
    }

    const k = kennung(req, null);
    if (pfad === "/api/kontakt/quittung") {
      /* Eigener, fail-closed Zähler (`kontakt-quittung`: 30 / 10 Min.), getrennt von `kontakt` (5/h) und `verifizieren`. */
      const bq = await bremse("kontakt-quittung", k, null, { nurHerkunft: true });
      if (bq.fehler) {
        await eigeneVermerkeZuruecknehmen(bq);
        await protokoll("kontakt", k, "fehler", "Quittungsbremse nicht prüfbar");
        return antwort({ ok: false, consumed: false, fehler: "ausgelastet", hinweis: HINWEIS_AUSGELASTET }, 503, origin);
      }
      if (!bq.frei) {
        await protokoll("kontakt", k, "gebremst", bq.grund);
        const wartet = Number(bq.wartet) || 60;
        return antwort({ ok: false, consumed: false, fehler: "zu-viele", wartet }, 429, origin, { "retry-after": String(wartet) });
      }
      if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers.get("content-type") || ""))) {
        return antwort({ ok: false, consumed: false, fehler: "medientyp" }, 415, origin);
      }
      const rq = await rumpfLesen(req);
      if (rq.fehler) return antwort({ ok: false, consumed: false, fehler: rq.fehler === 413 ? "zu-gross" : "kaputt" }, rq.fehler, origin);
      const hit = quittungEinloesen(rq.daten.quittung);
      if (!hit) {
        await protokoll("kontakt", k, "verworfen", "quittung-ungueltig");
        return antwort({ ok: false, consumed: false, fehler: "quittung-ungueltig" }, 404, origin);
      }
      await protokoll("kontakt", k, "quittung", hit.anliegen);
      return antwort({ ok: true, consumed: true, anliegen: hit.anliegen, zustellung: hit.zustellung }, 200, origin);
    }
    /* Je Herkunft zählt jede POST-Anfrage (auch 415/400/413 und verworfene). Die Gesamtgrenze (WEITERE.kontakt) zählt
       erst unten, nach Marke, Honigtopf und Eingabeprüfung (Review W13, M-1). */
    const b = await bremse("kontakt", k, null, { nurHerkunft: true });
    if (b.fehler) {
      await eigeneVermerkeZuruecknehmen(b);
      await protokoll("kontakt", k, "fehler", "Bremse nicht prüfbar");
      return antwort({ ok: false, fehler: "ausgelastet", hinweis: HINWEIS_AUSGELASTET }, 503, origin);
    }
    if (!b.frei) {
      await protokoll("kontakt", k, "gebremst", b.grund);
      const wartet = Number(b.wartet) || 60;
      return antwort({ ok: false, fehler: "zu-viele", wartet,
        hinweis: `Sie haben in kurzer Zeit mehrere Anfragen gesendet. Bitte versuchen Sie es in ${wartet > 60 ? `${Math.ceil(wartet / 60)} Minuten` : `${wartet} Sekunden`} erneut.` },
      429, origin, { "retry-after": String(wartet) });
    }

    if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers.get("content-type") || ""))) {
      return antwort({ ok: false, fehler: "medientyp",
        hinweis: "Die Anfrage konnte nicht gelesen werden. Bitte laden Sie die Seite neu und versuchen Sie es erneut." }, 415, origin);
    }

    const gelesen = await rumpfLesen(req);
    if (gelesen.fehler) return antwort({ ok: false, fehler: gelesen.fehler === 413 ? "zu-gross" : "kaputt",
      hinweis: "Die Anfrage war unvollständig. Bitte laden Sie die Seite neu und versuchen Sie es erneut." }, gelesen.fehler, origin);

    const d = gelesen.daten;
    /* Honigtopf und Zeitmarke: still verwerfen, Antwort wie beim Erfolg. */
    const honig = Object.hasOwn(d, "website") && d.website !== undefined && d.website !== null && d.website !== "";
    const zeit = markePruefen(d.marke);
    if (honig || zeit !== "gut") {
      await protokoll("kontakt", k, "verworfen", honig ? "honigtopf" : zeit);
      return antwort({ ok: true, hinweis: HINWEIS_ERFOLG }, 200, origin);
    }

    const p = pruefen(d);
    if (!p.ok) {
      await protokoll("kontakt", k, "eingabe", Object.keys(p.felder).join(",").slice(0, 80));
      return antwort({ ok: false, fehler: "eingabe", felder: p.felder,
        hinweis: "Bitte prüfen Sie die markierten Felder." }, 400, origin);
    }

    /* Einmalvermerk (Review W13, L-1) VOR der Gesamtgrenze (Nachprüfung M-1): synchron einlösen, ohne await seit
       der Markenprüfung. Wer dieselbe Marke wiederholt (auch parallel), wird still verworfen und zählt global nicht. */
    if (!markeEinloesen(d.marke)) {
      await protokoll("kontakt", k, "verworfen", "verbraucht");
      return antwort({ ok: true, hinweis: HINWEIS_ERFOLG }, 200, origin);
    }

    /* Gesamtgrenze nur für Anfragen, die wirklich versenden würden; erschöpft: Marke freigeben, neutraler Hinweis
       mit dem Postfach. */
    const g = await gesamtGrenze("kontakt");
    if (!g.frei) {
      markeFreigeben(d.marke);
      await protokoll("kontakt", k, "gebremst", g.grund);
      const wartet = Number(g.wartet) || 600;
      return antwort({ ok: false, fehler: "ausgelastet", hinweis: HINWEIS_AUSGELASTET }, 503, origin, { "retry-after": String(wartet) });
    }

    const istUnsicher = (x) => !!x && (
      x.unsicher === true
      || x.klasse === "unsicher"
      || x.code === "VERSAND_UNSICHER"
      || x.code === "VERSAND_UNSICHER_GESPERRT"
    );
    const intern = nachrichtBauen(p.daten);
    const replyTo = intern.replyTo && adresseGueltig(intern.replyTo) ? intern.replyTo : null;
    let r = null;
    if (postfachDa) {
      try {
        r = await senden(postfach, intern.betreff, intern.text, {
          html: intern.html,
          inlineBilder: intern.inlineBilder,
          idempotenz: `intern-${bestaetigungIdempotenz(d.marke)}`,
          ...(replyTo ? { replyTo } : {}),
        });
      } catch (err) {
        r = { ok: false, klasse: "temporaer", ...(istUnsicher(err) ? { unsicher: true } : {}) };
      }
    }
    /* Kein Postfach oder kein Mailweg (Trockenlauf): nichts geht hinaus. Statt die Anfrage zu verlieren, liegt sie in der
       internen Ablage; die Person erfährt ehrlich, dass keine E-Mail-Zustellung eingerichtet ist. Ein Fehler beim
       Speichern gibt die Marke frei und ist für die Person ein Versandfehler (fail-closed: keine Bestätigung ohne Ablage). */
    if (!postfachDa || (r && r.ok && r.trocken === true)) {
      const e = await eingangSpeichern(getStore({ name: "centric", consistency: "strong" }), p.daten);
      if (!e.ok) {
        markeFreigeben(d.marke);
        await protokoll("kontakt", k, "fehler", `Ablage: ${e.grund}`);
        if (e.grund === "voll") return antwort({ ok: false, fehler: "ausgelastet", hinweis: HINWEIS_AUSGELASTET }, 503, origin, { "retry-after": "3600" });
        return antwort({ ok: false, fehler: "versand", hinweis: HINWEIS_VERSAND }, 502, origin);
      }
      const quittung = quittungAusstellen(p.daten.anliegen, "gespeichert");
      await protokoll("kontakt", k, "gespeichert", p.daten.anliegen);
      return antwort({
        ok: true,
        zustellung: "gespeichert",
        anliegen: p.daten.anliegen,
        ...(quittung ? { quittung } : {}),
        hinweis: HINWEIS_GESPEICHERT,
      }, 200, origin);
    }
    if (!r || !r.ok) {
      const unsicher = istUnsicher(r);
      if (!unsicher) markeFreigeben(d.marke);
      await protokoll("kontakt", k, "fehler", `Versand: ${unsicher ? "unsicher" : String((r && r.klasse) || "unbekannt").slice(0, 40)}`);
      return antwort({ ok: false, fehler: "versand", hinweis: HINWEIS_VERSAND }, 502, origin);
    }
    const quittung = quittungAusstellen(p.daten.anliegen, "zugestellt");
    await protokoll("kontakt", k, "zugestellt", p.daten.anliegen);
    /* Optionale externe Eingangsbestätigung: nur bei ausdrücklichem Schalter, nur nach echter interner Zustellung,
       dedupliziert per HMAC (in lib/kontakt.mjs) und strikt ohne Echo frei eingegebener Formularwerte. */
    if (kontaktBestaetigungAn() && r.trocken !== true) {
      const vorlageId = kontaktEingangVorlageId(p.daten.anliegen);
      if (vorlageId && adresseGueltig(p.daten.mail) && bestaetigungMerken(p.daten.mail, p.daten.anliegen)) {
        const eingang = baueWebsiteMail(vorlageId);
        try {
          const br = await senden(p.daten.mail, eingang.betreff, eingang.text, {
            html: eingang.html,
            inlineBilder: eingang.inlineBilder,
            idempotenz: bestaetigungIdempotenz(d.marke),
          });
          if (!br || !br.ok) await protokoll("kontakt", k, "fehler", "bestaetigung-versand");
        } catch {
          await protokoll("kontakt", k, "fehler", "bestaetigung-versand");
        }
      }
    }
    return antwort({
      ok: true,
      zustellung: "zugestellt",
      anliegen: p.daten.anliegen,
      ...(quittung ? { quittung } : {}),
      hinweis: HINWEIS_ERFOLG,
    }, 200, origin);
  };
}

export default kontaktHandler();

/* aktiv (Review W13, L-2): Ohne Schalter antwortet der Server 404, bevor er den Rumpf liest (server.mjs). */
export const config = { path: ["/api/kontakt", "/api/kontakt/marke", "/api/kontakt/quittung"], rumpfMax: RUMPF_MAX, aktiv: kontaktFormularAn };
