import { datenschutzErstinformation } from "../lib/datenschutz-erstinformation.mjs";
import { pilotEntwurf } from "../lib/pilot-stoerung-hilfe.mjs";
import { vertragsdatenAn } from "../lib/schalter.mjs";
import { getStore } from "../lib/ablage.mjs";
import { spurLesen, spurFuerBetreiber, GRENZEN, herkunftErlaubt, bremse, kennungPerson, zuVielAntwort } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { spurGelegentlichAufraeumen } from "../lib/spurfrist.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { betreiberPflicht, betreiberFaktorFrisch, betreiberZweifaktorId } from "../lib/betreiber-zweifaktor.mjs";
import { qaBetreiberRaum } from "../lib/qa-raum.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { registrierungLage } from "../lib/registrierung-lage.mjs";
import { alleKontenStreng } from "../lib/konten.mjs";
import { zugangsInventur } from "../lib/zugangsinventur.mjs";
import { verwalterListe, verwalterAblaufLage } from "../lib/verwalter.mjs";
import { inventurMitUebergang } from "../lib/b3-uebergang.mjs";
import { betreibercodesLage } from "../lib/betreibercodes-lage.mjs";
import { zustand, webhookSender, alarmWebhookUrlPruefen } from "../lib/gesund.mjs";
import { historieLesen, historieAendern, quittieren, vorfallAnlegen, vorfallStand, PUSH_GERAETE_MAX } from "../lib/alarm-historie.mjs";
import { kanaeleSender, alarmMailAdresse, kundenAdressenAusStore } from "../lib/alarm-kanaele.mjs";
import { emailKonfig } from "../lib/email-design/konfig.mjs";
import { ANDROID_PUSH_HOSTS, alarmAllowlistAktiv, internerAlarmEmpfaengerPruefen } from "../lib/betriebs-richtlinien.mjs";
import { pushEndpunktErlaubt } from "../lib/webpush.mjs";
import { betriebZustand, protokollAuswahl, filterWert, protokollMenge } from "../lib/betrieb-lage.mjs";
import { tarifShadowAuswertung, tarifShadowZaehler, tarifStriktZaehler } from "../lib/tarif-weg.mjs";

/* ==========================================================================
   BETRIEBSLAGE
   Was ist auf dem Server passiert? Nur für den Betreiber, nur ohne
   personenbezogene Daten — Kennungen sind gekürzte Prüfsummen, keine
   Adressen und keine Namen.
   ========================================================================== */

const gesetztEnv = (name) => !!(process.env[name] || "").trim();

const antwort = (d, status = 200) => new Response(JSON.stringify(d),
  { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

/* Nr. 32/33/50: Meldungen der Überwachung für die Konsole. Nur Prüfungsnamen, Stufen, Zeiten und Zahlen. */
async function meldungen(store) {
  const h = await historieLesen(store);
  const z = await zustand().catch(() => null);
  const k = (z && z.pruefungen && z.pruefungen.kapazitaet) || null;
  const vapid = gesetztEnv("VAPID_PUBLIC") && gesetztEnv("VAPID_PRIVATE")
    ? process.env.VAPID_PUBLIC.trim() : null;
  const allowlistAktiv = alarmAllowlistAktiv(emailKonfig(process.env), process.env);
  return {
    pilotEntwurfAktiv: vertragsdatenAn(),
    ereignisse: h.ereignisse, vorfaelle: h.vorfaelle, kapazitaet: k,
    /* Sicherungsstatus und übrige Prüfungen der Überwachung: nur Stufe und freigegebene Zahlen (lib/betrieb-lage.mjs). */
    betrieb: betriebZustand(z),
    kanaele: { mail: alarmMailAdresse(h.mail) || null, webhook: alarmWebhookUrlPruefen((process.env.CENTRIC_ALARM_WEBHOOK || "").trim()).ok,
      pushGeraete: h.push.length, vapid, allowlistAktiv, nurAndroidPush: allowlistAktiv },
  };
}

/* Handlungen an den Meldungen: quittieren, Datenschutzvorfall erfassen und fortschreiben, Push dieses Geräts. */
async function handeln(store, rumpf, jetzt) {
  const a = rumpf && rumpf.aktion;
  if (a === "quittieren")
    return (await historieAendern(store, (h) => quittieren(h, rumpf.id, jetzt))) ? antwort({ ok: true }) : antwort({ fehler: "Meldung nicht gefunden." }, 404);
  if (a === "vorfall-anlegen") {
    const r = await historieAendern(store, (h) => vorfallAnlegen(h, rumpf.kenntnis, jetzt));
    if ("fehler" in r) return antwort({ fehler: r.fehler }, 422);
    /* Sofortmeldung; ein Fehler eines Kanals ändert an der Erfassung nichts. */
    const webhook = (process.env.CENTRIC_ALARM_WEBHOOK || "").trim();
    const aktivAllowlist = alarmAllowlistAktiv(emailKonfig(process.env), process.env);
    const kundenAdressen = await kundenAdressenAusStore(store);
    await kanaeleSender({
      store,
      webhook: alarmWebhookUrlPruefen(webhook).ok ? webhookSender(webhook) : null,
      kundenAdressen,
      nurAndroidPush: aktivAllowlist,
    })({ dienst: "CENTRIC",
      art: "datenschutzvorfall", stufe: "kritisch", betroffen: ["datenschutzvorfall"], zeit: new Date(jetzt).toISOString() }).catch(() => {});
    return antwort({ ok: true, id: r.id });
  }
  if (a === "vorfall-stand")
    return (await historieAendern(store, (h) => vorfallStand(h, rumpf.id, rumpf.status, jetzt)))
      ? antwort({ ok: true }) : antwort({ fehler: "Dieser Schritt ist nicht möglich." }, 409);
  if (a === "mail") {
    const adresse = rumpf.adresse === "" ? "" : alarmMailAdresse(rumpf.adresse);
    if (rumpf.adresse !== "" && !adresse) return antwort({ fehler: "Diese Adresse ist ungültig." }, 422);
    if (adresse) {
      const allowlistAktiv = alarmAllowlistAktiv(emailKonfig(process.env), process.env);
      const kundenAdressen = await kundenAdressenAusStore(store);
      const pruefung = internerAlarmEmpfaengerPruefen({
        kanal: "email",
        empfaenger: adresse,
        kundenAdressen,
        konfig: emailKonfig(process.env),
        env: process.env,
        allowlistPflicht: allowlistAktiv,
      });
      if (!pruefung.ok) return antwort({ fehler: "Diese Adresse ist nicht für interne Betreiber-Alarme freigegeben." }, 422);
    }
    await historieAendern(store, (h) => { h.mail = adresse; });
    return antwort({ ok: true });
  }
  if (a === "push-anmelden") {
    const g = rumpf.anmeldung;
    if (!g || !pushEndpunktErlaubt(g.endpoint) || !g.keys || typeof g.keys.p256dh !== "string" || typeof g.keys.auth !== "string"
      || g.keys.p256dh.length > 200 || g.keys.auth.length > 100) return antwort({ fehler: "Diese Anmeldung ist ungültig." }, 422);
    if (alarmAllowlistAktiv(emailKonfig(process.env), process.env)) {
      let host = "";
      try { host = new URL(g.endpoint).hostname.toLowerCase(); } catch { host = ""; }
      if (!ANDROID_PUSH_HOSTS.includes(host)
        || !internerAlarmEmpfaengerPruefen({ kanal: "android_push", endpoint: g.endpoint }).ok) {
        return antwort({ fehler: "Bei aktiver Betreiber-Allowlist sind nur Android-Push-Endpunkte zulässig." }, 422);
      }
    }
    await historieAendern(store, (h) => {
      h.push = [{ endpoint: g.endpoint, keys: { p256dh: g.keys.p256dh, auth: g.keys.auth } },
        ...h.push.filter((x) => x.endpoint !== g.endpoint)].slice(0, PUSH_GERAETE_MAX);
    });
    return antwort({ ok: true });
  }
  if (a === "push-entfernen") {
    await historieAendern(store, (h) => { h.push = []; });
    return antwort({ ok: true });
  }
  return antwort({ fehler: "Unbekannte Handlung." }, 400);
}

export default async (req) => {
  if (req.method === "POST" && !herkunftErlaubt(req))
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  /* Die Sitzung kommt aus dem einen Prüfpunkt (lib/arbeitssitzung.mjs): Merkmal,
     Frist, Untätigkeit und — bei einer Sitzung aus einem Konto — der Anker. */
  const s = (await arbeitssitzungLesen(req,
    { store: getStore({ name: "centric", consistency: "strong" }) })).sitzung;
  if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
  if (s.rolle !== "betreiber") return antwort({ fehler: "Nur für den Betreiber." }, 403);
  if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true)
    return antwort({ fehler: "Keine Berechtigung." }, 403);
  if (qaBetreiberRaum(s))
    return antwort({ fehler: "Globale Betriebslage ist für raumgebundene QA-Betreibersitzungen gesperrt.", code: "QA_RAUM_VERWEIGERT" }, 403);
  if (betreiberPflicht() && s.zweifaktor !== true) {
    await sitzungBeenden(merkmalAus(req));
    return antwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
  }

  const ERLAUBTE_AKTIONEN = new Set(["quittieren", "vorfall-anlegen", "vorfall-stand", "mail", "push-anmelden", "push-entfernen", "pilot-entwurf", "vorfall-information"]);

  if (req.method === "POST") {
    const b = await bremse("schreiben", kennungPerson(s));
    if (!b.frei) return zuVielAntwort(b.wartet);
    let rumpf = null;
    try { const t = await req.text(); if (t.length <= 4000) rumpf = JSON.parse(t); } catch { /* ungültig */ }
    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf))
      return antwort({ fehler: "Unbekannte Handlung." }, 400);
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    if (!ERLAUBTE_AKTIONEN.has(rumpf.aktion))
      return antwort({ fehler: "Unbekannte Handlung." }, 400);
    const lageStore = getStore({ name: "centric", consistency: "strong" });
    const faktor = await betreiberFaktorFrisch({ store: lageStore, k: kennungPerson(s), sitzung: s, code: rumpf.zweifaktor });
    if (faktor && faktor.antwort) return faktor.antwort;
    if (betreiberPflicht() && (!faktor || faktor.aktiv !== true)) {
      return antwort({ fehler: "Diese Handlung braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.", zweifaktor: "einrichten" }, 403);
    }
    if (rumpf.aktion === "vorfall-information") {
      if (!vertragsdatenAn()) return antwort({ fehler: "Vertragsdaten sind nicht freigeschaltet." }, 404);
      if (s.zweifaktor !== true || faktor?.aktiv !== true || !s.konto)
        return antwort({ fehler: "Betreiberzugang und frischer zweiter Faktor erforderlich." }, 403);
      try {
        const akteur = betreiberZweifaktorId(String(s.konto)).slice(0, 16);
        const r = await datenschutzErstinformation(lageStore, rumpf, akteur);
        return antwort(r.daten, r.status);
      } catch {
        return antwort({ fehler: "Ergebnis offen. Bitte den Verlauf neu laden und den Verantwortlichen unverzüglich über den vereinbarten Weg informieren." }, 503);
      }
    }
    if (rumpf.aktion === "pilot-entwurf") {
      if (!vertragsdatenAn()) return antwort({ fehler: "Vertragsdaten sind nicht freigeschaltet." }, 404);
      if (s.zweifaktor !== true || !faktor || faktor.aktiv !== true)
        return antwort({ fehler: "Bitte mit zweitem Faktor anmelden und einen frischen Code verwenden." }, 403);
      try {
        const r = await pilotEntwurf(lageStore, rumpf, kennungPerson(s));
        return antwort(r.daten, r.status);
      } catch { return antwort({ fehler: "Die Störung konnte nicht geprüft werden." }, 503); }
    }
    return handeln(lageStore, rumpf, Date.now());
  }

  const bLesen = await bremse("lesen", kennungPerson(s));
  if (!bLesen.frei) return zuVielAntwort(bLesen.wartet);

  const suche = new URL(req.url).searchParams;
  const rohTage = Math.floor(Number(suche.get("tage")));
  const tage = Number.isFinite(rohTage) && rohTage >= 1 ? Math.min(30, rohTage) : 7;
  const spur = await spurLesen(tage);

  /* Gelegentlich aufräumen (10 % je Aufruf), wie bisher. RECHT-1 R-06 (Betreiber 08.12.): Dieser Weg bleibt
     unverändert, bis die Löschregel AUFB-SPUR-01 bestätigt ist — sonst entfiele die heutige Bereinigung ersatzlos.
     Der tägliche Lauf (lib/spurfrist.mjs) zählt bis dahin nur. */
  spurGelegentlichAufraeumen();

  /* Wer hat sich selbst angelegt? Die Liste, die man abends durchgeht. */
  const selbst = (await getStore({ name: "centric", consistency: "strong" })
    .get("selbststarts", { type: "json" })) || [];

  const zaehl = {};
  for (const z of spur) {
    const k = `${z.art}:${z.ausgang}`;
    zaehl[k] = (zaehl[k] || 0) + 1;
  }
  const abgewiesen = spur.filter((z) => z.ausgang === "abgewiesen" || z.ausgang === "gebremst");
  const fehler = spur.filter((z) => z.art === "fehler");

  /* W6f: Öffentliche Registrierung, nur Zahlen je Tag (heute, gestern) mit Warnungen (lib/registrierung-lage.mjs). */
  const registrierung = [];
  for (const d of [0, 1]) {
    const tag = new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
    registrierung.push(await registrierungLage(getStore({ name: "centric", consistency: "strong" }), null, { tag })
      .catch(() => ({ tag, fehler: "nicht lesbar" })));
  }

  /* B3-1 (P18-SCHNITT, B-3): Zugänge ohne Person je Betrieb und Rolle — nur Zahlen, keine Codes, Prüfsummen oder
     Namen (lib/zugangsinventur.mjs). Streng gelesen: Eine unlesbare Ablage ist „nicht lesbar", nie „keine Zugänge". */
  const zugangsinventur = await alleKontenStreng(getStore({ name: "centric", consistency: "strong" }))
    .then((k) => zugangsInventur(k), () => ({ fehler: "nicht lesbar" }))
    /* B-3 (b): Tag der Übergangsfrist und Fälligkeit je Betrieb mit gemeinsamen Codes (lib/b3-uebergang.mjs). */
    .then((inv) => inventurMitUebergang(getStore({ name: "centric", consistency: "strong" }), inv, Date.now()).catch(() => inv));

  return antwort({
    meldungen: s.demo === true ? undefined
      : await meldungen(getStore({ name: "centric", consistency: "strong" })).catch(() => ({ fehler: "nicht lesbar" })),
    tage, gesamt: spur.length, registrierung, zaehl, grenzen: GRENZEN,
    abgewiesen: abgewiesen.length, fehler: fehler.length,
    /* Auffällige Kennungen: wer wurde mehrfach abgewiesen? */
    auffaellig: Object.entries(abgewiesen.reduce((a, z) => {
      a[z.kennung] = (a[z.kennung] || 0) + 1; return a; }, {}))
      .filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 20)
      .map(([kennung, n]) => ({ kennung, versuche: n })),
    /* Ohne Personenbezug (WP-14b, M1): keine Personenkennung, keine Ist-Zeiten, keine Schutzkennungen. */
    letzte: spur.slice(0, 100).map(spurFuerBetreiber),
    /* Protokoll-Einsicht der Konsole: nach Art und Ausgang gefiltert, bevor gekürzt wird (lib/betrieb-lage.mjs). */
    protokoll: protokollAuswahl(spur.map(spurFuerBetreiber),
      { art: filterWert(suche.get("art")), ausgang: filterWert(suche.get("ausgang")), max: protokollMenge(suche.get("zeilen")) }),
    /* W52-Review (d): Betreiberhinweis — Vergabe und Entzug des Einzelrechts zur Lohnfreigabe (Spur der Art „lohnfreigabe“). */
    lohnfreigabe: spur.filter((z) => z && z.art === "lohnfreigabe").slice(0, 50).map(spurFuerBetreiber),
    /* 08.03: aggregierte, personen- und mandantenfreie Tarif-Shadow-vs.-Strikt-Telemetrie (Default-Modus bleibt „protokoll“). */
    tarifShadow: tarifShadowAuswertung(spur, { zaehler: tarifShadowZaehler(), striktZaehler: tarifStriktZaehler() }),
    selbststarts: selbst.slice(0, 60),
    zugangsinventur,
    /* W55: Ablauf des Verwalterzugangs für die Betreiberkonsole — Datum, Resttage, gekürzte Kennungen, keine Namen. */
    verwalterablauf: await verwalterListe(getStore({ name: "centric", consistency: "strong" }))
      .then((l) => verwalterAblaufLage(l), () => ({ fehler: "nicht lesbar" })),
    /* W71 Z11 (E-8): Zahl der aktiven Betreibercodes, Warnung bei mehr als einem — nur hier, nie in /gesund. */
    betreibercodes: await alleKontenStreng(getStore({ name: "centric", consistency: "strong" }))
      .then((k) => betreibercodesLage(k, Date.now()), () => ({ fehler: "nicht lesbar" })),
  });
};

export const config = { path: "/lage", lesegrenze: true };
