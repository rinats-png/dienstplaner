/* ==========================================================================
   ALARMKANÄLE — Webhook, E-Mail, Smartphone-Push (Nr. 33)

   E-Mail nur an die eine Adresse, die der Betreiber in der Konsole hinterlegt
   hat, über den vorhandenen Versandweg (post.mjs). Push nur an Geräte, die der Betreiber in
   der Konsole selbst angemeldet hat (webpush.mjs, VAPID). Der Webhook bleibt
   wie in WP-05. Texte sind fest; übertragen werden nur Art, Stufe,
   Prüfungsnamen, Zeit und Zahlen. Ein Fehler eines Kanals hält die anderen
   nicht auf.

   Die Kanäle laufen im Anwendungsprozess: Bei einem Ausfall der Anwendung
   oder des Servers melden sie nichts. Dafür ist die Überwachung von außen
   zuständig (docs/BETRIEB-ALARMIERUNG.md).
   ========================================================================== */
import { sendeMail } from "./post.mjs";
import { sendePush } from "./webpush.mjs";
import { emailKonfig } from "./email-design/konfig.mjs";
import { vorlageRendern } from "./email-design/index.mjs";
import { historieLesen, historieAendern } from "./alarm-historie.mjs";
import {
  alarmAllowlistAktiv,
  internerAlarmEmpfaengerPruefen,
  pilotBetriebsKontaktePruefen,
  pilotStoerungsmeldungBewerten,
} from "./betriebs-richtlinien.mjs";

/**
 * Sammelt bekannte Kunden-E-Mail-Adressen aus dem Store für die Sperrprüfung nach Beschluss #24.
 * Wirft nie und gibt niemals Fehlertexte mit Adressen aus.
 * @param {any} store
 * @returns {Promise<string[]>}
 */
export async function kundenAdressenAusStore(store) {
  if (!store || typeof store.get !== "function") return [];
  /** @type {Set<string>} */
  const adressen = new Set();
  const merken = (wert) => {
    const adr = alarmMailAdresse(wert);
    if (adr) adressen.add(adr.toLowerCase());
  };
  try {
    const selbst = await store.get("selbststarts", { type: "json" }).catch(() => null);
    if (Array.isArray(selbst)) {
      for (const e of selbst) if (e && typeof e === "object") merken(e.email);
    }
  } catch { /* fehlende oder unlesbare Liste blockiert keinen internen Alarm */ }
  if (typeof store.list === "function") {
    try {
      const gelistet = await store.list({ prefix: "kern:" }).catch(() => null);
      const blobs = gelistet && Array.isArray(gelistet.blobs) ? gelistet.blobs : [];
      for (const b of blobs) {
        if (!b || typeof b.key !== "string") continue;
        const kern = await store.get(b.key, { type: "json" }).catch(() => null);
        const mandanten = kern && Array.isArray(kern.mandanten) ? kern.mandanten : [];
        for (const m of mandanten) {
          if (!m || typeof m !== "object") continue;
          merken(m.kontakt);
          merken(m.email);
          merken(m.rechnungsEmail);
        }
      }
    } catch { /* Best-Effort */ }
  }
  return [...adressen];
}

export const alarmMailAdresse = (/** @type {unknown} */ wert) => {
  const a = typeof wert === "string" ? wert.trim() : "";
  return a.length <= 200 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(a) ? a : "";
};

function alarmVorlageId(n) {
  const art = String((n && n.art) || "").toLowerCase();
  if (art.includes("ki") && (art.includes("kosten") || art.includes("budget"))) return "ki_kostenwarnung";
  if (art.includes("restore") || art.includes("wiederherstellung")) return "restore_status";
  if (art.includes("sicherung") || art.includes("backup")) return "sicherung_status";
  if (art.includes("sicherheit") || art.includes("datenschutz") || art === "alarm") return "sicherheit_alarm";
  if (art.includes("technik") || art.includes("ausfall")) return "technik_alarm";
  return "betrieb_hinweis";
}

function istKiBudgetAlarm(n, vid = alarmVorlageId(n)) {
  if (vid === "ki_kostenwarnung") return true;
  const betroffen = Array.isArray(n && n.betroffen) ? n.betroffen : [];
  return betroffen.length > 0 && betroffen.every((b) => typeof b === "string"
    && (b.startsWith("ki-pilotbudget:") || b.startsWith("ki-budget:")));
}

function kanalErgebnisBewerten(r) {
  if (!r || typeof r !== "object") return "unklar";
  if (r.trocken === true) return "trocken";
  if (r.ok === true) return "angenommen";
  if (r.klasse === "konfiguration") return "konfiguration";
  if (r.klasse === "gesperrt") return "gesperrt";
  if (r.klasse === "erloschen") return "erloschen";
  return "unklar";
}

export function meldungsText(n) {
  const betroffen = Array.isArray(n.betroffen) ? n.betroffen.join(", ") || "—" : "—";
  const z = n.zahlen ? `\nOffen: ${n.zahlen.offen}, unbestätigt: ${n.zahlen.unbestaetigt}, neu in 24 h: ${n.zahlen.neu}, `
    + `Datenschutzvorfälle offen: ${n.zahlen.datenschutzvorfaelle}` : "";
  return { betreff: `CENTRIC ${n.art}: ${n.stufe}`,
    text: `Art: ${n.art}\nStufe: ${n.stufe}\nBetroffen: ${betroffen}\nZeit: ${n.zeit}${z}\n\n`
      + "Einzelheiten und Bestätigung in der Betreiberkonsole unter „Meldungen“." };
}

/**
 * Ein Sender für alle eingerichteten Kanäle.
 * Gibt ausschließlich Kanalannahme-Zustände zurück; `persoenlicherEmpfang` ist immer `false`,
 * weil nur die Quittung in der Betreiberkonsole persönlichen Empfang belegt.
 * @param {{store: any, webhook?: ((n: any) => Promise<unknown>) | null, mail?: typeof sendeMail, mailAusfuehren?: ((ausfuehren: () => Promise<any>) => Promise<any>) | null, push?: typeof sendePush, pushBatch?: ((geraete: any[], titel: string, text: string, pfad: string, opt?: any) => Promise<any>) | null, kundenAdressen?: Iterable<unknown>, kundenAdressenLaden?: (() => Promise<Iterable<unknown>>) | null, nurAndroidPush?: boolean}} o
 */
export function kanaeleSender({ store, webhook = null, mail = sendeMail, mailAusfuehren = null, push = sendePush, pushBatch = null, kundenAdressen = [], kundenAdressenLaden = null, nurAndroidPush = undefined }) {
  return async (n) => {
    /* Beschlüsse #25–#27: Pilot-Meldungen (insbesondere Entwarnungen) dürfen nur
       mit geprüfter Behebung und gleichzeitiger Benachrichtigung von Hauptkontakt
       und Vertretung weitergereicht werden (niemals stiller Auto-Versand). */
    if (n && n.pilotMeldung && typeof n.pilotMeldung === "object") {
      const pm = n.pilotMeldung;
      if (n.pilotProfil !== undefined && !pilotBetriebsKontaktePruefen(n.pilotProfil).ok) {
        console.error("Alarm: Pilot-Meldung abgewiesen (PROFIL_UNVOLLSTAENDIG)");
        return {
          ok: false,
          abgelehnt: true,
          code: "PROFIL_UNVOLLSTAENDIG",
          kanalAnnahme: { webhook: "abgelehnt", mail: "abgelehnt", push: "abgelehnt" },
          persoenlicherEmpfang: false,
        };
      }
      const meldungEingabe = {
        stoerungKlasse: pm.stoerungKlasse,
        dauerMinuten: pm.dauerMinuten,
        meldungArt: pm.meldungArt,
        kontakte: pm.kontakte || (n.pilotProfil && {
          hauptkontakt: n.pilotProfil.hauptkontakt,
          vertretung: n.pilotProfil.vertretung,
        }),
        wesentlicheAenderung: pm.wesentlicheAenderung,
        aenderungsgrund: pm.aenderungsgrund,
        erstinfoGesendet: pm.erstinfoGesendet,
        behebungGeprueft: pm.behebungGeprueft,
        geprueftAm: pm.geprueftAm,
        geprueftDurch: pm.geprueftDurch,
      };
      const pilotPruefung = pilotStoerungsmeldungBewerten(meldungEingabe);
      if (!pilotPruefung.ok || !pilotPruefung.gleichzeitig
        || !Array.isArray(pm.empfaenger)
        || !pm.empfaenger.includes("hauptkontakt")
        || !pm.empfaenger.includes("vertretung")) {
        const code = pilotPruefung.ok ? "KONTAKTE_UNVOLLSTAENDIG" : pilotPruefung.code;
        console.error(`Alarm: Pilot-Meldung abgewiesen (${code})`);
        return {
          ok: false,
          abgelehnt: true,
          code,
          kanalAnnahme: { webhook: "abgelehnt", mail: "abgelehnt", push: "abgelehnt" },
          persoenlicherEmpfang: false,
        };
      }
    }
    const alarmEnv = process.env;
    const vid = alarmVorlageId(n);
    const kiBudget = istKiBudgetAlarm(n, vid);
    /* Beschluss #24 / § 20: KI-Budget- und Pilotbudget-Alarme ausschließlich an den
       Betreiber per E-Mail (Allowlist-Pflicht) und Android-Push — kein Webhook. */
    const nurAndroidAktiv = kiBudget
      ? true
      : (nurAndroidPush === undefined
        ? alarmAllowlistAktiv(emailKonfig(alarmEnv), alarmEnv)
        : nurAndroidPush === true);
    const { betreff, text } = meldungsText(n);
    const kanalAnnahme = {
      webhook: kiBudget ? "abgelehnt" : (webhook ? "unklar" : "nicht_eingerichtet"),
      mail: "nicht_eingerichtet",
      push: "nicht_eingerichtet",
    };
    let erloschenePush = 0;
    const wege = [];
    if (webhook && !kiBudget) {
      wege.push(Promise.resolve().then(() => webhook(n)).then((r) => {
        kanalAnnahme.webhook = r === undefined ? "angenommen" : kanalErgebnisBewerten(r);
      }));
    }
    const stand = await historieLesen(store).catch(() => null);
    const an = alarmMailAdresse(stand && stand.mail);
    if (an) {
      let effektiveKundenAdressen = kundenAdressen;
      if (typeof kundenAdressenLaden === "function"
        && kundenAdressen !== null && kundenAdressen !== undefined
        && typeof kundenAdressen !== "string" && typeof kundenAdressen[Symbol.iterator] === "function") {
        const geladen = await kundenAdressenLaden().catch(() => []);
        const gesamt = new Set();
        for (const x of kundenAdressen) gesamt.add(x);
        if (geladen && typeof geladen !== "string" && typeof geladen[Symbol.iterator] === "function") {
          for (const x of geladen) gesamt.add(x);
        }
        effektiveKundenAdressen = gesamt;
      }
      /* Beschluss #24: Niemals stand.mail selbst in die Allowlist injizieren —
         ausschließlich unverändertes process.env und bekannte Kundenadressen prüfen.
         Für ki_kostenwarnung / KI-Budget-Alarme bleibt die Allowlist auch ohne gesetzte Env-Variable Pflicht. */
      const empfaengerPruefung = internerAlarmEmpfaengerPruefen({
        kanal: "email",
        empfaenger: an,
        kundenAdressen: effektiveKundenAdressen,
        konfig: emailKonfig(alarmEnv),
        env: alarmEnv,
        allowlistPflicht: vid === "ki_kostenwarnung" || kiBudget,
      });
      if (!empfaengerPruefung.ok) {
        kanalAnnahme.mail = "abgelehnt";
        console.error(`Alarm: interner Mail-Empfaenger abgewiesen (${empfaengerPruefung.grund})`);
      } else {
        const gerendert = vorlageRendern(vid, {
          ...(vid === "ki_kostenwarnung" ? (n.kiPayload || {}) : {}),
          art: n.art,
          bereich: n.art,
          stufe: n.stufe,
          betroffen: Array.isArray(n.betroffen) ? n.betroffen : [],
          zeitpunkt: n.zeit,
          zahlen: n.zahlen,
          ergebnis: n.ergebnis,
          empfaenger: vid === "ki_kostenwarnung" ? an : undefined,
        }, alarmEnv);
        kanalAnnahme.mail = "unklar";
        const mailSenden = () => mail(an, gerendert.betreff || betreff, gerendert.text || text, {
          html: gerendert.html,
          inlineBilder: gerendert.inlineBilder,
          dringend: n.stufe === "kritisch",
        });
        wege.push(Promise.resolve().then(() => (typeof mailAusfuehren === "function" ? mailAusfuehren(mailSenden) : mailSenden())).then((r) => {
          kanalAnnahme.mail = kanalErgebnisBewerten(r);
          if (!r || !r.ok) console.error(`Alarm: Mail nicht angenommen (${(r && r.klasse) || "Fehler"})`);
        }));
      }
    }
    const geraete = stand && Array.isArray(stand.push) ? stand.push : [];
    if (geraete.length) {
      const erlaubtGeraete = geraete.filter((g) => {
        if (nurAndroidAktiv && !internerAlarmEmpfaengerPruefen({ kanal: "android_push", endpoint: g && g.endpoint }).ok) {
          console.error("Alarm: Push-Ziel nach Richtlinie #24 abgewiesen (KEIN_ANDROID_PUSH_HOST)");
          return false;
        }
        return true;
      });
      if (!erlaubtGeraete.length) {
        kanalAnnahme.push = "abgelehnt";
      } else if (typeof pushBatch === "function") {
        kanalAnnahme.push = "unklar";
        wege.push(Promise.resolve().then(() => pushBatch(erlaubtGeraete, "CENTRIC Betrieb", betreff, "/", { dringend: n.stufe === "kritisch" })).then((r) => {
          kanalAnnahme.push = kanalErgebnisBewerten(r);
          if (r && Number.isInteger(r.erloschenAnzahl)) erloschenePush = r.erloschenAnzahl;
        }));
      } else {
        kanalAnnahme.push = "unklar";
        wege.push((async () => {
          const weg = [];
          const ergebnisse = [];
          for (const g of erlaubtGeraete) {
            const r = await push(g, "CENTRIC Betrieb", betreff, "/", { dringend: n.stufe === "kritisch" });
            ergebnisse.push(kanalErgebnisBewerten(r));
            if (r && !r.ok && r.erloschen) weg.push(g.endpoint);
          }
          erloschenePush = weg.length;
          if (weg.length) await historieAendern(store, (h) => { h.push = h.push.filter((g) => !weg.includes(g.endpoint)); });
          if (ergebnisse.every((s) => s === "angenommen")) kanalAnnahme.push = "angenommen";
          else if (ergebnisse.every((s) => s === "trocken")) kanalAnnahme.push = "trocken";
          else if (ergebnisse.every((s) => s === "erloschen")) kanalAnnahme.push = "erloschen";
          else if (ergebnisse.every((s) => s === "gesperrt")) kanalAnnahme.push = "gesperrt";
          else if (ergebnisse.every((s) => s === "konfiguration")) kanalAnnahme.push = "konfiguration";
          else kanalAnnahme.push = "unklar";
        })());
      }
    }
    if ((!webhook || kiBudget) && !an && geraete.length === 0) {
      const betroffen = Array.isArray(n.betroffen) ? n.betroffen.join(", ") || "—" : "—";
      console.warn(`Zustand: ${n.art} ${n.stufe} (${betroffen}) — kein Alarmkanal eingerichtet`);
    }
    for (const r of await Promise.allSettled(wege))
      if (r.status === "rejected") console.error(`Alarm: Kanal gescheitert (${r.reason && r.reason.name || "Fehler"})`);
    return {
      ok: Object.values(kanalAnnahme).some((s) => s === "angenommen"),
      kanalAnnahme,
      persoenlicherEmpfang: false,
      erloschenePush,
    };
  };
}
