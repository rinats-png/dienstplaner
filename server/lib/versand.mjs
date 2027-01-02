/* ==========================================================================
   VERSAND — Mitteilungen zustellen, ohne parallelen Mehrfachversand (Commit 4)

   Wer zustellt, ist der Server. Empfänger, Adresse, Push-Anmeldung, Titel
   und Text kommen aus dem gespeicherten Stand des Betriebs, zu dem die
   Mitteilung gehört — nie aus der Anfrage.

   Status je Mitteilung und Kanal (mail, push) in der Ablage:
     zustellung:<raum>:<mandantId>:<h>:<kanal>
       { status, versuche, zeit, nid, grund?, code?, klasse?, naechster? }
   status: offen (Versuch läuft) · gesendet · fehler · gescheitert · uebersprungen.
   Für Anzeige und Auskunft (anzeigeStatus):
     gesendet → zugestellt · fehler → zurueckgestellt (Wiederholung geplant)
     gescheitert → fehlgeschlagen (endgültig) · uebersprungen · offen → laeuft
   gesendet, gescheitert und uebersprungen sind endgültig.
   <h> ist ein Hash der Mitteilungskennung (feste Schlüssellänge).

   Gegen doppelten Versand reicht Lesen → Senden → Schreiben nicht: Zwei
   gleichzeitige Anstöße läsen beide „noch nicht gesendet". Deshalb wird
   jeder Versuch vorher atomar beansprucht:
     zustellclaim:<raum>:<mandantId>:<h>:<kanal>:<versuch>
   angelegt mit setJSONWennNeu (ablage.mjs: link(), EEXIST für alle außer
   einem). Nur wer den Versuch bekommt, sendet.

   WP-30 — Produktion:
   - Warteschlange in der Ablage: Ein Fehlschlag setzt `naechster` (Backoff,
     zustellregeln.mjs) und legt zustellwarte:<raum>:<mandantId>:<h>:<kanal>
     an. nachfassen() (Takt in server.mjs) holt Fälliges ab — auch einen
     Versuch, der nach dem Claim abgestürzt ist (Frist OFFEN_FRIST). Ohne
     Client, der nachfragt, geht nichts verloren und nichts doppelt hinaus.
   - Dauerhafte Anbieterfehler (400/422, Push 400/413) werden nie wiederholt;
     nur ein ausdrücklich ungültiger Empfänger (post.mjs: ursache
     "empfaenger") sperrt die Adresse bis zu ihrer Änderung (unzustellbar:…,
     Adresswert als HMAC). Absender-/Konfigurationsfehler sperren niemanden.
   - Kontingente je Person/Betrieb/Tag (zustellquote:…, atomare Plätze),
     fail-closed: nicht lesbar → zurückgestellt, nie „frei“. Ein Platz je
     Mitteilung, Kanal und Tag (Marke …:n-<h>), nicht je Versuch. Echte
     Notrufe (istNotruf, Nachtrag 2) haben eine Reserve — andere dringende
     Arten nicht; ist die Betriebsgrenze erreicht, wird bis zum nächsten Tag
     (Berlin) zurückgestellt, nicht verworfen. Ein zurückgestellter Versuch
     gibt seine Plätze wieder frei.
   - Fristen: Mail 15 s, Push 10 s (post.mjs, webpush.mjs); nachfassen()
     beginnt nach `bis` keinen Satz mehr. Claim und Status tragen die Zeit
     ihres Schreibens, nicht die des Anstoßes (Nachtrag 2, F2/F3).

   Nachtrag Opus-Review (B3): Der Wartesatz steht VOR dem Claim. Bricht der
   Prozess zwischen Claim und Status „offen“ ab, holt nachfassen() den
   Versuch nach OFFEN_FRIST ab; ein Claim, der älter ist als OFFEN_FRIST und
   dessen Versuch nie den Status „offen“ erreicht hat, gilt als abgestürzt
   (es ging nichts hinaus — gesendet wird erst nach „offen“), und der
   nächste Versuch wird beansprucht. nachfassen() nimmt das Älteste zuerst
   und schiebt, was es nicht erledigen konnte, um OFFEN_FRIST nach hinten.
   - Inhalt ist ein Hinweis, nie der gespeicherte Text (zustellregeln.mjs).
   - Entwurfsregel, Sammelschalter je Kanal, Anonymisierte ohne Weg.
   - Aufräumen: Zustellprotokoll nach Frist, Waisen-Anmeldungen, Person
     gelöscht (personBereinigen).

   Was das garantiert — und was nicht (keine absolute Genau-einmal-Zustellung):
   - Der atomare Claim verhindert, dass gleichzeitige Anstöße denselben
     Versuch mehrfach senden.
   - gesendet, gescheitert und uebersprungen sind endgültig.
   - Crash-Fenster: Bricht ein Prozess nach dem externen Versand, aber vor dem
     Abschluss des Status ab, steht der Status auf „offen“. Nach OFFEN_FRIST
     wiederholt nachfassen() den Versuch mit demselben Idempotenzschlüssel
     (Mail: bei Resend als Idempotency-Key, 24 Stunden wirksam; bei SMTP als
     deterministische Message-ID aus opt.idempotenz, Deduplizierung hängt vom
     empfangenden Mailserver ab) bzw. demselben Topic (Push, ersetzt ein noch
     nicht abgeholtes Duplikat). Ein Rest bleibt: Sendet der Anbieter nach mehr
     als 24 Stunden, dedupliziert der Mailserver nicht anhand der Message-ID
     oder hat das Gerät die erste Push-Nachricht schon abgeholt, kann sie ein
     zweites Mal ankommen. Höchstens versucheMax() Versuche insgesamt.

   Push-Register: push:<raum>:<mandantId>:<personId> — eine Anmeldung je
   Person (ein Gerät). Abmelden (E-9) entfernt sie nur, wenn sie zum Gerät
   gehört, das sich abmeldet (gleicher Endpunkt); ohne Angabe zum Gerät
   (ältere Oberfläche) wie bisher immer. Der alte Schlüssel push:<raum>:<personId> trug keinen
   Betrieb; er wird nur übernommen, wenn die Kennung im Raum in genau einem
   Betrieb vorkommt — sonst bleibt er liegen und wird nie benutzt. Eine
   Anmeldung von vor dem Entfernen des Betriebs erbt ein wieder eingefügter
   nicht (betriebsfolge.mjs).

   Empfänger ist nur, wer im Betrieb gilt und dessen Zugänge nicht ruhen
   (personengueltig.mjs, aktivePerson) — geprüft bei jedem Versuch.
   ========================================================================== */

import { createHash, createHmac } from "node:crypto";
import { istProduktion } from "./umgebung.mjs";
import { hmacMitUebergang } from "./pfeffer-pruefen.mjs";
import { sendeMail, anwendungsAdresse, mailwegKonfiguriert } from "./post.mjs";
import { vorlageRendern } from "./email-design/index.mjs";
import { sendePush } from "./webpush.mjs";
import { pushBetriebBeobachten } from "./push-betrieb.mjs";
import { ZUSTELLARTEN, istNotruf } from "./mitteilungen.mjs";
import { krankMitteilungUeberholt } from "./krankmeldung.mjs";
import { bestandLesenStreng as bestandLesen } from "./bestand.mjs";
import { hinweis, pushZiel, betrifftEntwurf, backoffPlan, versucheMax, naechsterVersuch,
  kontingente, kontingentTag, naechsterKontingentTag, kanalAus, einzeilig } from "./zustellregeln.mjs";
import { zustellEreignis } from "./zustellzaehler.mjs";
import { resturlaubHinweisNieHinaus } from "./resturlaub-hinweise.mjs";
import { istTestOderDemoraum, testraumMailFrei, testraumMailTagMax, testraumMailGesamtMax } from "./testraum.mjs";
import { mailbestaetigungModus, adresseBestaetigt, bestaetigungEntfernen } from "./mailbestaetigung.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { ohneKennungEindeutig } from "./erstbefuellung.mjs";
import { bindungEntwertet } from "./betriebsfolge.mjs";
import { widerrufstandZuFuer } from "./widerrufstand-tor.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";
import { vertragLaufendFuerHintergrund } from "./vertragsstatus-ablage.mjs";
import { personenFeedsWiderrufen } from "./feedwiderruf.mjs";
import { ausfallketteMasterAn } from "./ausfallkette.mjs";

export const istAusfallketteNid = (nid) => typeof nid === "string" && nid.startsWith("n-ausfall-");

export const KANAELE = ["mail", "push"];
const ENDGUELTIG = ["gesendet", "uebersprungen", "gescheitert"];
const OFFEN_FRIST_MS = 15 * 60 * 1000;
/* Ältere Mitteilungen gehen nicht mehr hinaus — sonst ließe sich der ganze
   Altbestand eines Betriebs auf einen Schlag zustellen. */
const ALTER_MAX_MS = 7 * 24 * 60 * 60 * 1000;
/* Höchstzahl der Push-Anmeldungen je Betrieb: Eine je Person, und mehr
   Personen hat kein Betrieb. Schutz gegen eine Flut von Anmeldungen. */
/** Obergrenze je Betrieb; CENTRIC_PUSH_JE_BETRIEB_MAX (1 bis 100000) stellt sie um. */
export const pushJeBetriebMax = () => {
  const w = Number(process.env.CENTRIC_PUSH_JE_BETRIEB_MAX);
  return Number.isInteger(w) && w >= 1 && w <= 100000 ? w : 5000;
};

const h = (s) => createHash("sha256").update(String(s)).digest("hex").slice(0, 24);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const gleichId = (a, b) => String(a) === String(b);

export const pushSchluessel = (raum, mandantId, personId) => `push:${raum}:${mandantId}:${personId}`;
const altPushSchluessel = (raum, personId) => `push:${raum}:${personId}`;
export const statusSchluessel = (raum, mandantId, nachrichtId, kanal) =>
  `zustellung:${raum}:${mandantId}:${h(nachrichtId)}:${kanal}`;
const claimPraefix = (raum, mandantId, nachrichtId, kanal) =>
  `zustellclaim:${raum}:${mandantId}:${h(nachrichtId)}:${kanal}:`;
const claimSchluessel = (raum, mandantId, nachrichtId, kanal, versuch) =>
  `${claimPraefix(raum, mandantId, nachrichtId, kanal)}${versuch}`;
export const warteSchluessel = (raum, mandantId, nachrichtId, kanal) =>
  `zustellwarte:${raum}:${mandantId}:${h(nachrichtId)}:${kanal}`;
export const sperrSchluessel = (raum, mandantId, personId) => `unzustellbar:${raum}:${mandantId}:${h(personId)}`;
const quotenPraefix = (raum, mandantId, tag, kanal, wer) => `zustellquote:${raum}:${mandantId}:${tag}:${kanal}:${wer}:`;

/** Kommt die Kennung im Raum in genau einem Betrieb vor? */
export function eindeutigImRaum(bestand, personId) {
  return (Array.isArray(bestand && bestand.mandanten) ? bestand.mandanten : [])
    .filter((m) => istObjekt(m) && Array.isArray(m.personen)
      && m.personen.some((p) => istObjekt(p) && gleichId(p.id, personId))).length === 1;
}

/** Die Push-Anmeldung der Person — mit Übernahme des alten Schlüssels. */
export async function pushAnmeldung(store, raum, bestand, mandantId, personId) {
  /* Ohne Zeitangabe gilt eine Anmeldung nach einem Entfernen des Betriebs als älter (fail-closed). */
  const gilt = async (schluessel) => {
    const meta = await store.getMetadata(schluessel).catch(() => null);
    return !bindungEntwertet(bestand, mandantId, meta && meta.metadata && meta.metadata.zeit);
  };
  const neu = await store.get(pushSchluessel(raum, mandantId, personId), { type: "json" }).catch(() => null);
  if (neu) return (await gilt(pushSchluessel(raum, mandantId, personId))) ? neu : null;
  if (!eindeutigImRaum(bestand, personId)) return null;
  const alt = await store.get(altPushSchluessel(raum, personId), { type: "json" }).catch(() => null);
  if (!alt || !(await gilt(altPushSchluessel(raum, personId)))) return null;
  await store.setJSON(pushSchluessel(raum, mandantId, personId), alt,
    { metadata: { zeit: new Date().toISOString(), uebernommen: "ja" } });
  await store.delete(altPushSchluessel(raum, personId)).catch(() => {});
  return alt;
}

/**
 * Die Anmeldung der Person speichern. Je Person genau eine (ein Gerät); eine
 * neue ersetzt die alte. Je Betrieb höchstens pushJeBetriebMax().
 * @returns {Promise<boolean>} false, wenn die Obergrenze des Betriebs erreicht ist
 */
export async function pushAnmelden(store, raum, bestand, mandantId, personId, anmeldung) {
  const schluessel = pushSchluessel(raum, mandantId, personId);
  const vorhanden = await store.getMetadata(schluessel).catch(() => null);
  if (!vorhanden) {
    const { blobs } = await store.list({ prefix: `push:${raum}:${mandantId}:` });
    if (blobs.length >= pushJeBetriebMax()) return false;
  }
  await store.setJSON(schluessel, anmeldung, { metadata: { zeit: new Date().toISOString() } });
  if (eindeutigImRaum(bestand, personId)) await store.delete(altPushSchluessel(raum, personId)).catch(() => {});
  return true;
}

/**
 * Das Gerät, das sich abmeldet, aus einem Anfragerumpf (E-9, 2026-11-18):
 * - `undefined`: der Rumpf sagt nichts über das Gerät (ältere Oberfläche) —
 *   dann gilt das bisherige Verhalten: die Anmeldung der Person wird entfernt.
 * - `null`: dieses Gerät hat keine Push-Anmeldung — nichts wird entfernt.
 * - `{ endpoint }`: nur eine Anmeldung mit genau diesem Endpunkt wird entfernt.
 * Ein Rumpf, der `geraet` in falscher Form trägt, zählt als „sagt nichts“
 * (bisheriges, strengeres Verhalten).
 * @returns {undefined|null|{endpoint: string}}
 */
export function geraetAusRumpf(rumpf) {
  if (!istObjekt(rumpf) || !Object.prototype.hasOwnProperty.call(rumpf, "geraet")) return undefined;
  const g = rumpf.geraet;
  if (g === null) return null;
  if (istObjekt(g) && typeof g.endpoint === "string" && g.endpoint.length > 0 && g.endpoint.length <= 4000) return { endpoint: g.endpoint };
  return undefined;
}

/**
 * Die Push-Anmeldung der Person entfernen — seit E-9 nur die des Geräts, das
 * sich abmeldet. Es gibt je Person eine Anmeldung (das zuletzt angemeldete
 * Gerät). Meldet sich ein anderes Gerät der Person ab (Logout, „Mitteilungen
 * auf diesem Gerät“ aus), bleibt die Anmeldung des angemeldeten Geräts stehen.
 * Ohne Angabe zum Gerät (`geraet === undefined`, ältere Oberfläche) bleibt es
 * beim bisherigen Verhalten: die Anmeldung der Person wird entfernt.
 * @param {undefined|null|{endpoint: string}} [geraet]  siehe geraetAusRumpf
 */
export async function pushAbmelden(store, raum, bestand, mandantId, personId, geraet = undefined) {
  const eindeutig = eindeutigImRaum(bestand, personId);
  if (geraet === undefined) {
    await store.delete(pushSchluessel(raum, mandantId, personId)).catch(() => {});
    if (eindeutig) await store.delete(altPushSchluessel(raum, personId)).catch(() => {});
    return;
  }
  if (geraet === null) return;
  const diesesGeraet = async (schluessel) => {
    const a = await store.get(schluessel, { type: "json" }).catch(() => null);
    return istObjekt(a) && typeof a.endpoint === "string" && a.endpoint === geraet.endpoint;
  };
  const neu = pushSchluessel(raum, mandantId, personId);
  if (await diesesGeraet(neu)) await store.delete(neu).catch(() => {});
  if (eindeutig && await diesesGeraet(altPushSchluessel(raum, personId)))
    await store.delete(altPushSchluessel(raum, personId)).catch(() => {});
}

/**
 * AU-3 (Audit 15.12.2026): Wird der Zugangscode einer Person gesperrt, endet auch die Push-Anmeldung der Person — sonst
 * ginge jede Mitteilung weiter an das Gerät des gesperrten Zugangs. Es gilt die Anmeldung der Person (je Person ein Gerät,
 * keine Zuordnung zum Code); sie wird wie beim Abmelden entfernt (neuer und, wenn die Kennung im Raum eindeutig ist,
 * alter Schlüssel). Wer weiter einen anderen gültigen Zugang hat, meldet das Gerät neu an (strenger, nie weiter).
 * Konten ohne Person bleiben unberührt; der Betrieb kommt aus `mandantId`, ohne Kennung nur bei eindeutiger Stelle (ohneKennungEindeutig).
 * @param {any} store
 * @param {any[]} konten  die gesperrten Konten (Raum `bestand`, Betrieb, Person)
 * @param {(raum: string) => Promise<any>} bestandVon  liefert den Bestand des Raums (oder null)
 * @returns {Promise<number>} wie vielen Personen die Anmeldung entzogen wurde
 */
export async function pushDerGesperrtenEntfernen(store, konten, bestandVon) {
  const raeume = new Map();
  let n = 0;
  for (const k of konten) {
    if (!istObjekt(k) || typeof k.bestand !== "string" || !k.bestand || k.person === null || k.person === undefined || k.person === "") continue;
    if (!raeume.has(k.bestand)) raeume.set(k.bestand, await Promise.resolve(bestandVon(k.bestand)).catch(() => null));
    const bestand = raeume.get(k.bestand);
    const ms = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
    /* Ohne Kennung nur nach der Bindungsregel (W243/W225): genau ein Betrieb an Stelle 0, sonst wird nichts geraten. */
    const mandantId = typeof k.mandantId === "string" && k.mandantId ? k.mandantId
      : (ohneKennungEindeutig(bestand, k.betrieb) ? ms[0].id : null);
    if (typeof mandantId !== "string" || !mandantId) continue;
    await pushAbmelden(store, k.bestand, bestand, mandantId, String(k.person));
    n += 1;
  }
  return n;
}

/** Was die Person für diese Art bekommen möchte (ohne Prüfung der Wege). */
export function gewuenscht(person, art) {
  const v = ZUSTELLARTEN[art];
  if (!v) return { mail: false, push: false };
  const z = istObjekt(person.zustellung) && istObjekt(person.zustellung[art]) ? person.zustellung[art] : {};
  return { mail: typeof z.mail === "boolean" ? z.mail : v.mail, push: typeof z.push === "boolean" ? z.push : v.push };
}

const mailAdresse = (p) => {
  const a = typeof p.email === "string" ? p.email.trim() : "";
  return a.includes("@") && a.length <= 254 && !/[\r\n\0]/.test(a) ? a : null;
};

/** Der Adresswert einer Sperre: HMAC mit dem Server-Schlüssel (CENTRIC_PFEFFER,
    nur aus der Umgebung), kein reiner Hash — ein ungesalzener SHA-256 einer
    Mailadresse ließe sich mit einer Adressliste zurückrechnen. Ohne Pfeffer
    (Entwicklung) der einfache Hash. Ändert sich der Pfeffer, passt keine
    Sperre mehr: Sie verfällt, statt falsch zu treffen.
    Nachtrag 2 (F7): In der Auslieferung (NODE_ENV=production) gibt es ohne
    Pfeffer KEINEN Wert — dann wird keine Sperre geschrieben und keine
    gilt (fail-closed für die Adresse: kein zurückrechenbarer Hash in der
    Ablage). Folge: Ein ungültiger Empfänger wird je Mitteilung einmal
    versucht (dauerhaft, nie wiederholt), aber nicht gesperrt.
    @returns {string|null} */
const sperrWert = (adresse) => {
  const a = String(adresse).toLowerCase();
  const pfeffer = process.env.CENTRIC_PFEFFER;
  if (typeof pfeffer === "string" && pfeffer.trim().length > 0)
    return createHmac("sha256", pfeffer).update(`unzustellbar:${a}`).digest("hex").slice(0, 32);
  return istProduktion() ? null : h(a);
};
/** Gilt diese Sperre für diese Adresse? Nur mit Ursache „empfaenger“ (B2).
 *  Im OP-13-PR-3-Übergang (`CENTRIC_PFEFFER_ALT` explizit gesetzt) wird rein lesend auch gegen den Alt-Pfeffer geprüft. */
const sperreGilt = (sperre, an) => {
  const wert = sperrWert(an);
  if (wert === null || !istObjekt(sperre) || sperre.ursache !== "empfaenger" || typeof sperre.adresse !== "string") return false;
  const pfeffer = process.env.CENTRIC_PFEFFER;
  if (typeof pfeffer === "string" && pfeffer.trim().length > 0) {
    const a = String(an).toLowerCase();
    return hmacMitUebergang(
      sperre.adresse,
      (p) => createHmac("sha256", p).update(`unzustellbar:${a}`).digest("hex").slice(0, 32),
    ).ok;
  }
  return sperre.adresse === wert;
};

function planungVorlageId(n) {
  if (istNotruf(n)) return "einspringen_angebot";
  switch (n && n.art) {
    case "planFreigegeben": return "plan_veroeffentlicht";
    case "planGeaendert":
    case "planVorlaeufig": return "plan_geaendert";
    case "antragEntschieden": return "antrag_entschieden";
    case "tauschAngebot": return "diensttausch";
    case "krankmeldungEingegangen": return "krankmeldung_hinweis";
    case "einspringen":
    case "offeneSchicht": return "einspringen_angebot";
    case "urlaubVerfaellt":
    case "planBestaetigen":
    case "zeitFehlt":
    case "nachweisLaeuftAb":
    case "aushang":
    case "uebergabeFehlt":
    case "einsatzZugesagt":
    case "kiPauseVerlangt": return "erinnerung";
    default: return "erinnerung";
  }
}

const ERINNERUNG_THEMA_JE_ART = Object.freeze({
  urlaubVerfaellt: "fristen",
  nachweisLaeuftAb: "fristen",
  planBestaetigen: "planung",
  zeitFehlt: "rueckmeldung",
  aushang: "allgemein",
  uebergabeFehlt: "rueckmeldung",
  einsatzZugesagt: "planung",
  kiPauseVerlangt: "rueckmeldung",
});

/** Der Hinweis — nie der gespeicherte Titel oder Text (zustellregeln.mjs).
    Der Betriebsname ist eine Zeile ohne Steuerzeichen (B2: keine Kopfzeilen-Injektion). */
function mailInhalt(m, n) {
  const t = hinweis(n);
  const name = einzeilig(m.name);
  const vorlageId = planungVorlageId(n);
  const thema = vorlageId === "erinnerung" && n && Object.prototype.hasOwnProperty.call(ERINNERUNG_THEMA_JE_ART, n.art)
    ? ERINNERUNG_THEMA_JE_ART[n.art]
    : undefined;
  const monat = typeof n?.tag === "string" && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(n.tag)
    ? n.tag.slice(0, 7)
    : undefined;
  const gerendert = vorlageRendern(vorlageId, {
    betrieb: name || undefined,
    vorlaeufig: n?.art === "planVorlaeufig",
    monat,
    ...(thema ? { thema } : {}),
    appUrl: anwendungsAdresse(),
  });
  const betreff = vorlageId === "erinnerung" && t.titel && t.titel !== "Neue Mitteilung"
    ? einzeilig(`${t.titel} — ${name || "CENTRIC"}`, 180)
    : (gerendert.betreff || `${t.titel} — ${name || "CENTRIC"}`);
  return {
    betreff,
    text: gerendert.text,
    html: gerendert.html,
    inlineBilder: gerendert.inlineBilder,
  };
}

/* ------------------------------------------------------------ Kontingente */

/** @type {Map<string, number>} niedrigster Platz, der noch frei sein kann
    (ein freigegebener Platz senkt den Merker wieder, plaetzeFreigeben) */
const platzGrenze = new Map();

/**
 * Beansprucht einen Platz des Tageskontingents — atomar, je Platz ein Anlegen.
 * Liefert den belegten Platz oder null, wenn die Obergrenze erreicht ist.
 * Wirft, wenn die Ablage nicht antwortet (der Aufrufer stellt dann zurück:
 * fail-closed).
 * @returns {Promise<{schluessel: string, praefix?: string, k?: number}|null>}
 */
export async function platzBeanspruchen(store, praefix, limit) {
  if (limit <= 0) return null;
  let k = Math.max(1, platzGrenze.get(praefix) || 1);
  while (k <= limit) {
    if (await store.setJSONWennNeu(`${praefix}${k}`, { k })) {
      if (platzGrenze.size > 5000) platzGrenze.clear();
      platzGrenze.set(praefix, k + 1);
      return { schluessel: `${praefix}${k}`, praefix, k };
    }
    k += 1;
  }
  platzGrenze.set(praefix, limit + 1);
  if (platzGrenze.size > 5000) platzGrenze.clear();
  return null;
}

/** Nachtrag 2 (F6): Plätze eines Versuchs, der nicht hinausgeht, wieder
    freigeben — sonst belegte ein zurückgestellter Versuch das Kontingent der
    Person oder Quelle, ohne dass etwas gesendet wurde. Ein Fehler beim
    Freigeben lässt den Platz belegt (strenger, nie großzügiger). */
async function plaetzeFreigeben(store, plaetze) {
  for (const pl of [...plaetze].reverse()) {
    await store.delete(pl.schluessel).catch(() => {});
    if (pl.praefix && Number.isInteger(pl.k)) platzGrenze.set(pl.praefix, Math.min(platzGrenze.get(pl.praefix) || 1, pl.k));
  }
}

/** Nur für Prüfungen und nach dem Löschen von Plätzen: den Merker vergessen. */
export function kontingentCacheLeeren() { platzGrenze.clear(); }

/** Wer hat den Vorgang ausgelöst? Nur Servermitteilungen tragen eine Quelle
    (Notruf, Tauschmeldung); Mitteilungen der Planung laufen unter „ohne“. */
const quelleVon = (n) => (istObjekt(n.quelle) && n.quelle.von !== undefined && n.quelle.von !== null ? String(n.quelle.von) : null);

/**
 * Versandbremse für einen Kanal einer Mitteilung (Nachtrag Opus-Review B1, B4;
 * Nachtrag 2 F1, F5, F6):
 * - Ein Platz je Mitteilung, Kanal und Tag: Die Marke …:n-<h> hält fest,
 *   dass diese Mitteilung heute schon gezählt ist — eine Wiederholung nach
 *   einem Fehler des Anbieters belegt keinen zweiten Platz.
 * - Normale Arten: Personengrenze (Empfängerschutz; darüber „person“ —
 *   endgültig nicht gesendet), dann der nicht reservierte Teil der
 *   Betriebsgrenze (darüber „zurueck“ — zurückgestellt).
 * - Dringende Arten ohne Notruf (Planung: planGeaendert, einspringen,
 *   uebergabeFehlt): keine Personengrenze, aber je Empfänger begrenzt
 *   (Grenze „paar“ unter der Quelle „ohne“; darüber „person“); dann NUR der
 *   nicht reservierte Teil (F1: die Reserve gehört Notrufen).
 * - Notrufe (istNotruf): je Empfänger und Quelle (paar) und je Quelle — die
 *   Quellengrenze zählt Notrufe (quelle.id), nicht Mails (F5): ein Notruf an
 *   drei Empfänger zählt einmal. Dann der nicht reservierte Teil, danach die
 *   Reserve. Jede Grenze darüber: „zurueck“ (F5: ein Notruf wird bis zum
 *   nächsten Tag zurückgestellt, nicht verworfen).
 * - Geht der Versuch nicht hinaus, werden die schon belegten Plätze wieder
 *   freigegeben (F6).
 * - SI-P3: Mail aus einem Test- oder Demoraum (lib/testraum.mjs) — nur mit
 *   Freigabe, dann zuerst ein Platz der Tagesobergrenze je Raum (über alle
 *   Betriebe des Raums), dann ein Platz der Gesamtgrenze über alle Test-/
 *   Demoräume; darüber „testraum“ (endgültig nicht gesendet).
 * Wirft, wenn die Ablage nicht antwortet (der Aufrufer stellt zurück).
 * @returns {Promise<"frei"|"person"|"zurueck"|"testraum">}
 */
async function kontingentPruefen(store, { raum, m, n, p, kanal, jetzt }) {
  const tag = kontingentTag(jetzt);
  const marke = `zustellquote:${raum}:${m.id}:${tag}:${kanal}:n-${h(n.id)}`;
  if (await store.getMetadata(marke)) return "frei";
  const k = kontingente();
  const mail = kanal === "mail";
  const betrieb = mail ? k.betriebMail : k.betriebPush;
  const reserve = mail ? k.reserveMail : k.reservePush;
  const paar = mail ? k.paarMail : k.paarPush;
  const praefix = (wer) => quotenPraefix(raum, m.id, tag, kanal, wer);
  /** @type {{schluessel: string, praefix?: string, k?: number}[]} */
  const belegt = [];
  const nimm = async (wer, limit) => {
    const pl = await platzBeanspruchen(store, praefix(wer), limit);
    if (pl) belegt.push(pl);
    return !!pl;
  };
  const nein = async (/** @type {"person"|"zurueck"} */ ergebnis) => { await plaetzeFreigeben(store, belegt); return ergebnis; };
  if (mail && istTestOderDemoraum(raum, m)) {
    const pl = await platzBeanspruchen(store, `zustellquote:${raum}:raum:${tag}:mail:testraum:`, testraumMailTagMax());
    if (!pl) return "testraum";
    belegt.push(pl);
    const gesamt = await platzBeanspruchen(store, `zustellquote:_testraeume:alle:${tag}:mail:testraum:`, testraumMailGesamtMax());
    if (!gesamt) { await plaetzeFreigeben(store, belegt); return "testraum"; }
    belegt.push(gesamt);
  }
  if (istNotruf(n)) {
    const q = quelleVon(n) ?? "ohne";
    if (!(await nimm(`p-${h(p.id)}:d-${h(q)}`, paar))) return nein("zurueck");
    /* F5: ein Platz je Notruf (quelle.id), nicht je Mitteilung. Zwei
       Mitteilungen desselben Notrufs, die gleichzeitig zum ersten Mal
       zählen, können zwei Plätze belegen — strenger, nie großzügiger. */
    const qMarke = `${praefix(`q-${h(q)}`)}i-${h(n.quelle.id)}`;
    if (!(await store.getMetadata(qMarke))) {
      if (!(await nimm(`q-${h(q)}`, mail ? k.quelleMail : k.quellePush))) return nein("zurueck");
      await store.setJSON(qMarke, { tag });
      belegt.push({ schluessel: qMarke });
    }
    if (!(await nimm("b", betrieb - reserve)) && !(await nimm("r", reserve))) return nein("zurueck");
  } else if ((ZUSTELLARTEN[n.art] || {}).dringend) {
    if (!(await nimm(`p-${h(p.id)}:d-${h("ohne")}`, paar))) return nein("person");
    if (!(await nimm("b", betrieb - reserve))) return nein("zurueck");
  } else {
    if (!(await nimm(`p-${h(p.id)}`, mail ? k.personMail : k.personPush))) return nein("person");
    if (!(await nimm("b", betrieb - reserve))) return nein("zurueck");
  }
  await store.setJSON(marke, { tag });
  return "frei";
}

/* ---------------------------------------------------------------- Kanal */

/**
 * Ein Kanal einer Mitteilung. Gibt "erledigt" (endgültig) oder "offen"
 * (später erneut anstoßen) zurück. Wirft nicht für Versandfehler.
 */
async function kanalZustellen(store, { raum, bestand, m, n, p, kanal, jetzt, uhr, ausfallketteAn = ausfallketteMasterAn() }) {
  /* Nachtrag 2 (F3): `jetzt` gilt für die Entscheidungen (Frist, Backoff,
     Kontingenttag); Claim und Status tragen die Zeit, zu der sie geschrieben
     werden (uhr()), und die Übernahme eines Claims misst gegen uhr(). Sonst
     sähe ein Versuch, der in einem langen Durchgang spät beginnt, für andere
     Anstöße schon älter als OFFEN_FRIST aus — und würde übernommen. */
  const isoJetzt = () => new Date(uhr()).toISOString();
  const plan = backoffPlan();
  const max = versucheMax(plan);
  const sk = statusSchluessel(raum, m.id, n.id, kanal);
  const wk = warteSchluessel(raum, m.id, n.id, kanal);
  const st = await store.get(sk, { type: "json" }).catch(() => null);
  if (st && ENDGUELTIG.includes(st.status)) {
    await store.delete(wk).catch(() => {});              // B3: ein liegengebliebener Wartesatz wird geräumt
    return "erledigt";
  }
  /* D-01 / L2 (Rollback-Kante): Bei abgeschaltetem Master-Schalter oder deaktiviertem Betriebs-Opt-in
     keine `n-ausfall-*`-Mitteilungen weiter zustellen — VOR Claim/Status/Versuchszähler sicher zurückstellen
     (es sei denn, die Mitteilung ist älter als ALTER_MAX_MS — dann normal endgültig als "alt" schließen). */
  const erstelltPruef = Date.parse(n.erstellt || "");
  if (istAusfallketteNid(n.id) && Number.isFinite(erstelltPruef) && jetzt - erstelltPruef <= ALTER_MAX_MS
    && (ausfallketteAn !== true || !istObjekt(m.einstellungen)
      || !istObjekt(m.einstellungen.ausfallkette) || m.einstellungen.ausfallkette.an !== true)) {
    const naechster = new Date(uhr() + OFFEN_FRIST_MS).toISOString();
    await store.setJSON(wk, { raum, mandantId: m.id, nid: String(n.id), kanal, naechster }).catch(() => {});
    return "offen";
  }
  const bisher = st && Number.isInteger(st.versuche) ? st.versuche : 0;
  if (st && st.status === "offen" && jetzt - Date.parse(st.zeit || "") < OFFEN_FRIST_MS) return "offen";
  if (st && st.status === "fehler" && Number.isFinite(Date.parse(st.naechster || "")) && jetzt < Date.parse(st.naechster))
    return "offen";
  const zeit = new Date(jetzt).toISOString();
  const gescheitertNachVersuchen = async (anzahl) => {
    await store.setJSON(sk, { status: "gescheitert", versuche: anzahl, zeit, nid: String(n.id), grund: "versuche" });
    await store.delete(wk).catch(() => {});
    return "erledigt";
  };
  if (bisher >= max) return gescheitertNachVersuchen(bisher);
  /* B3: Der Wartesatz steht VOR dem Claim. Bricht der Prozess zwischen Claim
     und Status ab, holt nachfassen() die Mitteilung nach OFFEN_FRIST ab —
     auch beim ersten Versuch, für den es vorher keinen Wartesatz gab. */
  await store.setJSON(wk, { raum, mandantId: m.id, nid: String(n.id), kanal, naechster: new Date(jetzt + OFFEN_FRIST_MS).toISOString() })
    .catch(() => {});
  let versuch = bisher + 1;
  /** @type {number|null} der übernommene Versuch, dessen Ausgang unbekannt ist */
  let uebernommen = null;
  const claim = (v) => store.setJSONWennNeu(claimSchluessel(raum, m.id, n.id, kanal, v), { zeit: isoJetzt() });
  if (!(await claim(versuch))) {
    /* Den Versuch hat ein anderer Anstoß — oder ein Prozess, der nach dem
       Claim und vor dem Status „offen“ abgebrochen ist. Gesendet wird erst
       nach „offen“; ein so alter Claim ohne „offen“ hat also nichts
       hinausgeschickt. Dann gilt er als verbraucht, der nächste Versuch folgt. */
    const c = await store.get(claimSchluessel(raum, m.id, n.id, kanal, versuch), { type: "json" }).catch(() => null);
    const seit = c && Date.parse(c.zeit || "");
    if (!Number.isFinite(seit) || uhr() - seit < OFFEN_FRIST_MS) return "offen";
    uebernommen = versuch;
    versuch += 1;
    if (versuch > max) return gescheitertNachVersuchen(versuch - 1);
    if (!(await claim(versuch))) return "offen";
  }
  /* Blieb der Ausgang des vorigen Versuchs unbekannt (Absturz nach „offen“),
     geht derselbe Idempotenzschlüssel hinaus; nach einem bekannten Fehler ein neuer.
     Nachtrag 2 (F3): Wird ein Claim übernommen, ist der Ausgang SEINES Versuchs
     unbekannt — dann dessen Schlüssel, nie ein neuer (sonst stellte der
     Anbieter zu, falls der übernommene Versuch doch noch sendet). */
  const idemVersuch = st && st.status === "offen" ? bisher : (uebernommen ?? versuch);
  const schreiben = async (s, extra = {}) => {
    await store.setJSON(sk, { status: s, versuche: versuch, zeit: isoJetzt(), nid: String(n.id), ...extra });
  };
  const endgueltig = async (s, extra = {}) => {
    await schreiben(s, extra);
    await store.delete(wk).catch(() => {});
    return "erledigt";
  };
  await schreiben("offen");
  const status = (s, extra) => endgueltig(s, extra);
  const istUnsicher = (x) => !!x && (
    x.unsicher === true
    || x.klasse === "unsicher"
    || x.code === "VERSAND_UNSICHER"
    || x.code === "VERSAND_UNSICHER_GESPERRT"
  );
  const fehlschlag = async (r, code) => {
    if (istUnsicher(r)) {
      zustellEreignis(kanal, "endgueltig");
      return endgueltig("gescheitert", { grund: "unsicher", code: "unsicher", klasse: "unsicher" });
    }
    const klasse = r && (r.klasse === "dauerhaft" || r.klasse === "konfiguration") ? r.klasse : "temporaer";
    if (klasse === "dauerhaft") {
      zustellEreignis(kanal, "endgueltig");
      return endgueltig("gescheitert", { grund: "dauerhaft", code, klasse });
    }
    if (klasse === "konfiguration") zustellEreignis(kanal, "konfiguration");
    if (versuch >= max) {
      zustellEreignis(kanal, "endgueltig");
      return endgueltig("gescheitert", { grund: "versuche", code, klasse });
    }
    zustellEreignis(kanal, "zurueck");
    const retryAfterMs = r && Number.isInteger(r.retryAfterS) && r.retryAfterS > 0
      ? Math.min(r.retryAfterS, 3600) * 1000
      : 0;
    const naechster = new Date(Math.max(naechsterVersuch(versuch, jetzt, plan), jetzt + retryAfterMs)).toISOString();
    await schreiben("fehler", { code, klasse, naechster });
    await store.setJSON(wk, { raum, mandantId: m.id, nid: String(n.id), kanal, naechster });
    return "offen";
  };
  const codeVon = (r) => (r && Number.isInteger(r.status) ? `http-${r.status}` : r && r.klasse === "temporaer" ? "netz" : "unbekannt");

  /* Altbestand: vor Commit 4 hat der Browser zugestellt und das vermerkt. */
  const vorher = istObjekt(n.zugestellt) ? n.zugestellt[kanal] : null;
  if (vorher === "gesendet" || vorher === "trocken") return status("uebersprungen", { grund: "altbestand" });
  const erstellt = Date.parse(n.erstellt || "");
  if (!Number.isFinite(erstellt) || jetzt - erstellt > ALTER_MAX_MS) return status("uebersprungen", { grund: "alt" });
  if (!gewuenscht(p, n.art)[kanal] || kanalAus(p, kanal)) return status("uebersprungen", { grund: "aus" });
  /* S1: Nichts geht an Geräte oder Adressen von Personen, die nicht (mehr) gelten — ausgeschieden, deaktiviert,
     anonymisiert — oder deren Zugang nach einer Sperre ruht. Der Austrittstag zählt noch. */
  if (!aktivePerson(m, p.id, kontingentTag(jetzt))) return status("uebersprungen", { grund: "keinWeg" });
  if (betrifftEntwurf(m, n, p)) return status("uebersprungen", { grund: "entwurf" });
  if (krankMitteilungUeberholt(m, n)) return status("uebersprungen", { grund: "erledigt" });
  /* E-14: Resturlaub-Hinweise aus Demo- und Prüfbetrieben gehen nie hinaus (Mail und Push), auch nicht mit
     CENTRIC_TESTRAUM_MAIL — keine Nachricht an echte Personen (resturlaub-hinweise.mjs). */
  if (resturlaubHinweisNieHinaus(raum, m, n)) return status("uebersprungen", { grund: "testraum" });

  /* PUSH-1: Zustellung an Geräte gesperrt (Sicherheitsabschaltung): endgültig übersprungen, kein Versuch, keine
     Wiederholung und kein Nachholen nach der Aufhebung (sonst käme danach ein Schwall alter Hinweise). Die Mitteilung
     bleibt in der Anwendung; Mail ist nicht betroffen. */
  if (kanal === "push" && pushBetriebBeobachten().zustellungGesperrt) return status("uebersprungen", { grund: "push-gesperrt" });

  let an = null, anmeldung = null;
  if (kanal === "mail") {
    an = mailAdresse(p);
    if (!an) return status("uebersprungen", { grund: "keinWeg" });
    /* SI-P3: Aus Test- und Demoräumen keine Mail ohne Freigabe des Betreibers —
       sonst ließen sich frei gesetzte Adressen über unseren Absender
       anschreiben (Relay, Phishing). Push bleibt (lib/testraum.mjs). */
    if (istTestOderDemoraum(raum, m) && !testraumMailFrei()) return status("uebersprungen", { grund: "testraum" });
    /* E-9: Mit CENTRIC_MAILBESTAETIGUNG=pflicht nur an eine bestätigte Adresse
       (lib/mailbestaetigung.mjs). Vorgabe „aus“/„angebot“: wie bisher. Ablage
       nicht lesbar: zurückstellen, nicht endgültig überspringen. */
    if (mailbestaetigungModus() === "pflicht") {
      let ok;
      try { ok = await adresseBestaetigt(store, raum, m.id, p.id, an); } catch { return fehlschlag({ klasse: "temporaer" }, "bestaetigung-unlesbar"); }
      if (!ok) return status("uebersprungen", { grund: "unbestaetigt" });
    }
    const sperre = await store.get(sperrSchluessel(raum, m.id, p.id), { type: "json" }).catch(() => null);
    if (sperreGilt(sperre, an)) return status("uebersprungen", { grund: "unzustellbar" });
  } else {
    anmeldung = await pushAnmeldung(store, raum, bestand, m.id, p.id);
    if (!anmeldung) return status("uebersprungen", { grund: "keinWeg" });
  }

  /* Versandbremse: Kontingente. Ein Ausfall der Ablage stellt zurück. */
  let bremse;
  try {
    bremse = await kontingentPruefen(store, { raum, m, n, p, kanal, jetzt });
  } catch {
    return fehlschlag({ klasse: "temporaer" }, "kontingent-unlesbar");
  }
  if (bremse === "person") return status("uebersprungen", { grund: "kontingent" });
  if (bremse === "testraum") return status("uebersprungen", { grund: "testraum-grenze" });
  if (bremse === "zurueck") {
    /* B1: Die Betriebsgrenze ist erreicht (oder, Nachtrag 2 F5, eine
       Flut-Grenze eines Notrufs) — zurückstellen bis zum nächsten
       Kontingenttag (Mitternacht Berlin), nicht verwerfen. Kein Versuch ist
       verbraucht: Status mit den bisherigen Versuchen, der Claim wird
       freigegeben (erst den Status schreiben, dann den Claim löschen). */
    const naechster = new Date(naechsterKontingentTag(jetzt)).toISOString();
    await store.setJSON(sk, { status: "fehler", versuche: versuch - 1, zeit, nid: String(n.id),
      grund: "kontingent", code: "kontingent", naechster });
    await store.setJSON(wk, { raum, mandantId: m.id, nid: String(n.id), kanal, naechster });
    await store.delete(claimSchluessel(raum, m.id, n.id, kanal, versuch)).catch(() => {});
    return "offen";
  }

  const opt = `${h(n.id)}-${kanal}-${idemVersuch}`;
  if (kanal === "mail") {
    const { betreff, text, html, inlineBilder } = mailInhalt(m, n);
    const r = /** @type {any} */ (await sendeMail(an, betreff, text, {
      html,
      inlineBilder,
      idempotenz: opt,
      dringend: istNotruf(n) || !!(ZUSTELLARTEN[n.art] || {}).dringend,
    })
      .catch((e) => ({ ok: false, fehler: String(e), klasse: "temporaer", ...(istUnsicher(e) ? { unsicher: true } : {}) })));
    if (r.ok) {
      if (!r.trocken) zustellEreignis("mail", "zugestellt");
      return status("gesendet", r.trocken ? { trocken: true } : {});
    }
    /* B2: Gesperrt wird nur bei einem ausdrücklich ungültigen Empfänger —
       nie bei einem Fehler des Absenders, Schlüssels oder der Nachricht.
       Nachtrag 2 (F7): ohne Sperrwert (Auslieferung ohne Pfeffer) keine Sperre. */
    const wert = r.klasse === "dauerhaft" && r.ursache === "empfaenger" ? sperrWert(an) : null;
    if (wert !== null)
      await store.setJSON(sperrSchluessel(raum, m.id, p.id), { adresse: wert, ursache: "empfaenger", zeit }).catch(() => {});
    return fehlschlag(r, codeVon(r));
  }
  const t = hinweis(n);
  /* Nachtrag 2 (F4): Notrufe und dringende Arten mit hoher Dringlichkeit
     (Web Push „Urgency: high“ — das Gerät stellt sie auch im Ruhezustand zu). */
  const dringend = istNotruf(n) || !!(ZUSTELLARTEN[n.art] || {}).dringend;
  const r = /** @type {any} */ (await sendePush(anmeldung, t.titel, t.text, pushZiel(n), { topic: h(n.id), dringend, jetzt })
    .catch((e) => ({ ok: false, fehler: String(e), klasse: "temporaer" })));
  if (r.ok) {
    if (!r.trocken) zustellEreignis("push", "zugestellt");
    return status("gesendet", r.trocken ? { trocken: true } : {});
  }
  if (r.erloschen) {
    /* Nur die Anmeldung löschen, deren Endpunkt tatsächlich 404/410 gemeldet hat — eine inzwischen
       neu registrierte Anmeldung derselben Person bleibt erhalten. */
    const pk = pushSchluessel(raum, m.id, p.id);
    const aktuell = await store.get(pk, { type: "json" }).catch(() => undefined);
    if (aktuell === null || (istObjekt(aktuell) && aktuell.endpoint === anmeldung.endpoint)) {
      await store.delete(pk).catch(() => {});
    }
    return status("uebersprungen", { grund: "erloschen" });
  }
  return fehlschlag(r, codeVon(r));
}

/**
 * Stellt die Mitteilungen `ids` des Betriebs `m` zu. Der Empfänger muss
 * Person genau dieses Betriebs sein. `erlaubt(n, p)` entscheidet je
 * Mitteilung, ob dieser Anstoß sie auslösen darf.
 *
 * Ergebnis je Kennung: "erledigt" oder "offen". Unbekannt, fremd, nicht
 * erlaubt, ohne Weg und zugestellt sehen gleich aus („erledigt") — die
 * Antwort verrät nicht, ob es eine Mitteilung, eine Adresse oder eine
 * Push-Anmeldung gibt.
 * @param {any} store
 * @param {{raum: string, bestand: any, m: any, ids: string[], erlaubt?: (n: any, p: any) => boolean, jetzt?: number, ausfallketteMaster?: boolean}} auftrag
 * @returns {Promise<Map<string, "erledigt"|"offen">>}
 */
export async function zustellen(store, { raum, bestand, m, ids, erlaubt = () => true, jetzt = Date.now(), ausfallketteMaster = undefined }) {
  /* Nachtrag 2 (F3): `jetzt` ist der Bezug der Entscheidungen; was danach
     vergeht (langsame Anbieter), läuft in uhr() mit — Claim und Status
     tragen die fortgeschriebene Zeit. Ohne Vorgabe ist das Date.now(). */
  const anfang = Date.now();
  const uhr = () => jetzt + (Date.now() - anfang);
  const ausfallketteAn = ausfallketteMaster !== undefined ? ausfallketteMaster === true : ausfallketteMasterAn();
  const ergebnis = new Map();
  if (!istObjekt(m)) return ergebnis;
  const nachId = new Map((Array.isArray(m.nachrichten) ? m.nachrichten : [])
    .filter(istObjekt).map((n) => [String(n.id), n]));
  const personen = new Map((Array.isArray(m.personen) ? m.personen : [])
    .filter(istObjekt).map((p) => [String(p.id), p]));
  for (const id of ids) {
    const sid = String(id);
    if (ergebnis.has(sid)) continue;
    const n = nachId.get(sid);
    const p = n ? personen.get(String(n.personId)) : null;
    if (!n || !p || !erlaubt(n, p)) { ergebnis.set(sid, "erledigt"); continue; }
    let offen = false;
    for (const kanal of KANAELE) {
      const r = await kanalZustellen(store, { raum, bestand, m, n, p, kanal, jetzt, uhr, ausfallketteAn }).catch(() => "offen");
      if (r === "offen") offen = true;
    }
    ergebnis.set(sid, offen ? "offen" : "erledigt");
  }
  return ergebnis;
}

/* ------------------------------------------------------- Warteschlange */

/**
 * Holt fällige Wiederholungen ab (Takt in server.mjs). Liest je Raum den
 * gespeicherten Stand und stellt über zustellen() zu — also mit denselben
 * Regeln, Claims und Kontingenten wie ein Anstoß aus der Oberfläche. Eine
 * Mitteilung oder Person, die es nicht mehr gibt, wird aus der Warteschlange
 * genommen (Status „entfallen“).
 *
 * Nachtrag 2: Die Zeit läuft je Satz mit (F3, wie in zustellen()); mit
 * `bis` (Zeitpunkt auf der Skala von Date.now()) beginnt danach kein
 * weiterer Satz (F2) — der Rest bleibt fällig für den nächsten Takt.
 * Zusammen mit den Fristen bei Mail und Push (post.mjs, webpush.mjs) endet
 * jeder Durchgang.
 * @param {any} store
 * @param {{jetzt?: number, max?: number, durchsicht?: number, bis?: number, abbruch?: () => boolean, ausfallketteMaster?: boolean}} [opt]
 * @returns {Promise<{geprueft: number, angestossen: number, entfallen: number, fehler: number}>}
 */
export async function nachfassen(store, { jetzt = Date.now(), max = 100, durchsicht = 5000, bis = undefined, abbruch = () => false, ausfallketteMaster = undefined } = {}) {
  const anfang = Date.now();
  const uhr = () => jetzt + (Date.now() - anfang);
  const stoppen = () => abbruch() || (Number.isFinite(bis) && Date.now() >= bis);
  const ausfallketteAn = ausfallketteMaster !== undefined ? ausfallketteMaster === true : ausfallketteMasterAn();
  const aus = { geprueft: 0, angestossen: 0, entfallen: 0, fehler: 0 };
  if (stoppen()) return aus;
  const { blobs } = await store.list({ prefix: "zustellwarte:" });
  /* Was dieser Durchgang nicht erledigen konnte (Raum nicht lesbar, Versuch
     eines anderen Anstoßes noch unterwegs, oder Ausfallkette abgeschaltet),
     rückt um OFFEN_FRIST nach hinten — sonst belegte ein hängender Satz jeden
     Takt einen der Plätze. */
  const zurueckstellen = async (w) => {
    const t = uhr();
    const jetztSatz = await store.get(w.key, { type: "json" }).catch(() => null);
    if (istObjekt(jetztSatz) && Date.parse(jetztSatz.naechster || "") <= t)
      await store.setJSON(w.key, { ...jetztSatz, naechster: new Date(t + OFFEN_FRIST_MS).toISOString() }).catch(() => {});
  };
  const faellig = [];
  for (const b of blobs.slice(0, durchsicht)) {
    if (stoppen()) break;
    const w = await store.get(b.key, { type: "json" }).catch(() => null);
    if (!istObjekt(w) || typeof w.raum !== "string" || !w.raum || w.mandantId === undefined || w.mandantId === null
      || w.nid === undefined || w.nid === null || !KANAELE.includes(w.kanal)) {
      if (istObjekt(w)) aus.fehler += 1;
      await store.delete(b.key).catch(() => {});
      continue;
    }
    aus.geprueft += 1;
    const z = Date.parse(w.naechster || "");
    if (!Number.isFinite(z) || z > jetzt) continue;
    /* D-01 / L2: `n-ausfall-*` bei ausgeschaltetem Master außerhalb von `faellig` zurückstellen,
       damit reguläre Mitteilungen niemals durch geparkte Ausfallketten-Einträge verdrängt werden. */
    if (istAusfallketteNid(w.nid) && ausfallketteAn !== true) {
      await zurueckstellen({ key: b.key, ...w });
      continue;
    }
    faellig.push({ key: b.key, z, ...w });
  }
  /* B3: fair — das am längsten Fällige zuerst, nicht in Schlüsselordnung. */
  faellig.sort((a, b) => a.z - b.z || (a.key < b.key ? -1 : 1));
  const staende = new Map();
  for (const w of faellig.slice(0, max)) {
    if (stoppen()) break;
    try {
      /* Widerrufstand für diesen Raum nicht angewandt: nichts hinaus und nichts entfallen lassen, später erneut. */
      if (widerrufstandZuFuer(w.raum)) { await zurueckstellen(w); continue; }
      /* § 11 (BE19): Nach Vertragsende/Exportfenster/Abschluss keinen Hintergrund-Versand mehr anstoßen. */
      if (!(await vertragLaufendFuerHintergrund(store, w.raum, w.mandantId, heuteBerlin(new Date(uhr()))))) { await zurueckstellen(w); continue; }
      if (!staende.has(w.raum)) {
        const g = await bestandLesen(store, w.raum).catch(() => null);
        staende.set(w.raum, g && g.bestand ? g.bestand : null);
      }
      const bestand = staende.get(w.raum);
      if (!bestand) { aus.fehler += 1; await zurueckstellen(w); continue; }   // nicht lesbar: nie als „entfallen“ werten
      const m = (Array.isArray(bestand.mandanten) ? bestand.mandanten : []).find((x) => istObjekt(x) && gleichId(x.id, w.mandantId));
      const n = m && (Array.isArray(m.nachrichten) ? m.nachrichten : []).find((x) => istObjekt(x) && gleichId(x.id, w.nid));
      const p = n && (Array.isArray(m.personen) ? m.personen : []).find((x) => istObjekt(x) && gleichId(x.id, n.personId));
      if (!m || !n || !p) {
        const sk = statusSchluessel(w.raum, w.mandantId, w.nid, w.kanal);
        const st = await store.get(sk, { type: "json" }).catch(() => null);
        /* Hinweis Review: Ohne Raumsperre kann der Raum inzwischen gelöscht
           sein — dann keinen Statusschlüssel neu anlegen. Gibt es den Raum
           nicht (mehr), wird nur der Wartesatz geräumt. Ein endgültiger
           Status bleibt, wie er ist. */
        const nochDa = await bestandLesen(store, w.raum).catch(() => undefined);
        if (nochDa === undefined) { aus.fehler += 1; await zurueckstellen(w); continue; }
        if (nochDa && !(istObjekt(st) && ENDGUELTIG.includes(st.status)))
          await store.setJSON(sk, { status: "uebersprungen", versuche: 0, zeit: new Date(uhr()).toISOString(), nid: String(w.nid), grund: "entfallen" });
        await store.delete(w.key).catch(() => {});
        aus.entfallen += 1;
        continue;
      }
      await zustellen(store, { raum: w.raum, bestand, m, ids: [String(w.nid)], jetzt: uhr(), ausfallketteMaster: ausfallketteAn });
      await zurueckstellen(w);
      aus.angestossen += 1;
    } catch { aus.fehler += 1; }
  }
  return aus;
}

/* ------------------------------------------------- Anzeige und Auskunft */

/**
 * D-01 / L1: Prüft serverseitig, ob für genau diesen Raum und Betrieb echte,
 * nicht-trockene `status === "gesendet"`-Belege für BEIDE Kanäle (`mail` und `push`)
 * mit gültigem, nicht in der Zukunft liegendem Zeitstempel vorliegen (fail-closed).
 * @param {any} store
 * @param {string} raum
 * @param {string|number} mandantId
 * @param {{ durchsicht?: number, jetzt?: number }} [opt]
 * @returns {Promise<{ ok: boolean, mailOk: boolean, pushOk: boolean, fehler?: boolean }>}
 */
export async function zustellpruefungImStoreBelegt(store, raum, mandantId, { durchsicht = 5000, jetzt = Date.now() } = {}) {
  if (!store || typeof store.list !== "function" || typeof store.get !== "function"
    || typeof raum !== "string" || !raum || mandantId === undefined || mandantId === null || String(mandantId) === "") {
    return { ok: false, mailOk: false, pushOk: false, fehler: true };
  }
  const praefix = `zustellung:${raum}:${String(mandantId)}:`;
  let liste;
  try {
    liste = await store.list({ prefix: praefix });
  } catch {
    return { ok: false, mailOk: false, pushOk: false, fehler: true };
  }
  const blobs = Array.isArray(liste && liste.blobs) ? liste.blobs : [];
  /* L-09: Durchsichtsgrenze getrennt je Kanal (:mail / :push) zählen, damit >= 5.000 :mail-Belege
     vor :push-Schlüsseln nicht zu falsch-negativem pushOk: false führen. */
  const grenze = Number.isFinite(durchsicht) && durchsicht >= 0 ? Math.floor(durchsicht) : 5000;
  let mailOk = false;
  let pushOk = false;
  let mailGeprueft = 0;
  let pushGeprueft = 0;
  let lesefehler = false;
  const maxZeit = jetzt + 60_000;
  for (const b of blobs) {
    if ((mailOk || mailGeprueft >= grenze) && (pushOk || pushGeprueft >= grenze)) break;
    const key = b && typeof b.key === "string" ? b.key : "";
    const istMail = key.endsWith(":mail");
    const istPush = key.endsWith(":push");
    if (!istMail && !istPush) continue;
    if (istMail) {
      if (mailOk || mailGeprueft >= grenze) continue;
      mailGeprueft += 1;
    } else {
      if (pushOk || pushGeprueft >= grenze) continue;
      pushGeprueft += 1;
    }
    let st;
    try {
      st = await store.get(key, { type: "json" });
    } catch {
      lesefehler = true;
      continue;
    }
    if (!istObjekt(st) || st.status !== "gesendet" || st.trocken === true) continue;
    const z = typeof st.zeit === "string" ? Date.parse(st.zeit) : NaN;
    if (!Number.isFinite(z) || z > maxZeit) continue;
    if (istMail) mailOk = true;
    else pushOk = true;
  }
  const ok = mailOk && pushOk;
  return ok ? { ok: true, mailOk: true, pushOk: true } : { ok: false, mailOk, pushOk, ...(lesefehler ? { fehler: true } : {}) };
}

/** Der Zustellstatus in Wörtern der Oberfläche. Ohne Inhalt, ohne Adresse. */
export function anzeigeStatus(st) {
  if (!istObjekt(st)) return null;
  const stand = { gesendet: "zugestellt", fehler: "zurueckgestellt", gescheitert: "fehlgeschlagen",
    uebersprungen: "uebersprungen", offen: "laeuft" }[st.status] || "unbekannt";
  return { stand, versuche: Number.isInteger(st.versuche) ? st.versuche : 0, zeit: st.zeit || null,
    ...(st.grund ? { grund: st.grund } : {}), ...(st.trocken ? { trocken: true } : {}) };
}

/**
 * Der Zustellstatus der eigenen Mitteilungen einer Person (die neuesten 200):
 * für die Statusanzeige und die Auskunft nach Art. 15 DSGVO.
 */
export async function zustellStatusEigene(store, raum, m, personId) {
  const meine = (Array.isArray(m && m.nachrichten) ? m.nachrichten : [])
    .filter((n) => istObjekt(n) && gleichId(n.personId, personId)).slice(0, 200);
  const aus = [];
  for (const n of meine) {
    for (const kanal of KANAELE) {
      const st = await store.get(statusSchluessel(raum, m.id, n.id, kanal), { type: "json" }).catch(() => null);
      const a = anzeigeStatus(st);
      if (a) aus.push({ nachricht: String(n.id), kanal, ...a });
    }
  }
  return aus;
}

/** Wie ist der Versand eingerichtet? Nur ja/nein — nie ein Wert. */
export function zustellKonfiguration() {
  const gesetzt = (x) => !!(process.env[x] || "").trim();
  return {
    mail: mailwegKonfiguriert(),
    push: gesetzt("VAPID_PUBLIC") && gesetzt("VAPID_PRIVATE"),
  };
}

/* ------------------------------------------------------------ Aufräumen */

const praefixWeg = async (store, praefix) => {
  let n = 0;
  const { blobs } = await store.list({ prefix: praefix });
  for (const b of blobs) { await store.delete(b.key).catch(() => {}); n += 1; }
  return n;
};

/**
 * Bricht noch offene Wiederholungen (zustellwarte:) zu einem bereits
 * zurückgezogenen oder abgeschlossenen Krankmeldungsfall sofort ab, ohne
 * bereits zugestellte Status ("gesendet") zu verändern.
 */
export async function offeneFallZustellungenBeenden(store, { raum, m, fallId, jetzt = Date.now() }) {
  if (!istObjekt(m) || fallId === undefined || fallId === null) return 0;
  const betroffen = (Array.isArray(m.nachrichten) ? m.nachrichten : []).filter(
    (n) => istObjekt(n) && istObjekt(n.quelle) && n.quelle.art === "krankmeldung" && gleichId(n.quelle.id, fallId),
  );
  let beendet = 0;
  const zeit = new Date(jetzt).toISOString();
  for (const n of betroffen) {
    for (const kanal of KANAELE) {
      const wk = warteSchluessel(raum, m.id, n.id, kanal);
      if (await store.getMetadata(wk).catch(() => null)) {
        await store.delete(wk).catch(() => {});
        beendet += 1;
      }
      const sk = statusSchluessel(raum, m.id, n.id, kanal);
      const st = await store.get(sk, { type: "json" }).catch(() => null);
      if (istObjekt(st) && !ENDGUELTIG.includes(st.status)) {
        await store.setJSON(sk, {
          status: "uebersprungen",
          versuche: Number.isInteger(st.versuche) ? st.versuche : 0,
          zeit,
          nid: String(n.id),
          grund: "erledigt",
        }).catch(() => {});
      }
    }
  }
  return beendet;
}

/**
 * Löscht Zustellstatus, Claims und Wartemarken zu den Mitteilungen `ids` eines
 * Betriebs (die Person ist gelöscht, die Mitteilung entfallen).
 */
export async function zustellungenLoeschen(store, raum, mandantId, ids) {
  let n = 0;
  for (const id of ids) for (const kanal of KANAELE) {
    for (const k of [statusSchluessel(raum, mandantId, id, kanal), warteSchluessel(raum, mandantId, id, kanal)]) {
      if (await store.getMetadata(k).catch(() => null)) { await store.delete(k).catch(() => {}); n += 1; }
    }
    n += await praefixWeg(store, claimPraefix(raum, mandantId, id, kanal));
  }
  return n;
}

/**
 * Räumt alles zu einer Person ab: Push-Anmeldung, Adresssperre, Kontingent-
 * plätze und — mit `nachrichtenIds` — die Zustellstatus ihrer Mitteilungen.
 * Für Löschung der Person, Logout und Anonymisierung.
 */
export async function personBereinigen(store, raum, mandantId, personId, nachrichtenIds = []) {
  await store.delete(pushSchluessel(raum, mandantId, personId)).catch(() => {});
  await store.delete(sperrSchluessel(raum, mandantId, personId)).catch(() => {});
  await bestaetigungEntfernen(store, raum, mandantId, personId);          // E-9
  await personenFeedsWiderrufen(store, [{ raum, mandantId: String(mandantId), personId: String(personId) }]);
  const { blobs } = await store.list({ prefix: `zustellquote:${raum}:${mandantId}:` });
  const wer = `:p-${h(personId)}:`;
  for (const b of blobs) if (b.key.includes(wer)) await store.delete(b.key).catch(() => {});
  platzGrenze.clear();
  if (nachrichtenIds.length) await zustellungenLoeschen(store, raum, mandantId, nachrichtenIds);
}

/**
 * Art. 17 / Anonymisierung (auch nach Wiederherstellung einer älteren Sicherung):
 * räumt Push-Anmeldung (inkl. eindeutigem Altschlüssel), Adresssperre, Mailbestätigung,
 * Tageskontingente und Kalender-Feed samt Feeddaten der anonymisierten Person sofort ab.
 */
export async function personAnonymisiertBereinigen(store, raum, bestand, mandantId, personId) {
  await personBereinigen(store, raum, mandantId, personId);
  if (eindeutigImRaum(bestand, personId))
    await store.delete(altPushSchluessel(raum, personId)).catch(() => {});
}

/** Dasselbe für die Anmeldung beim Abmelden des Geräts (Logout) — seit E-9
    nur die Anmeldung dieses Geräts (pushAbmelden, geraetAusRumpf). */
export async function geraetAbmelden(store, raum, bestand, mandantId, personId, geraet = undefined) {
  await pushAbmelden(store, raum, bestand, mandantId, personId, geraet);
}

/**
 * Tägliche Aufräumarbeit:
 * 1. Zustellprotokoll (Status, Claims, Wartemarken) nach `tage` Tagen.
 * 2. Kontingentplätze von gestern und davor.
 * 3. Waisen: Push-Anmeldungen und Sperren von Personen, die es nicht mehr gibt
 *    oder die anonymisiert sind, und von Betrieben, die es nicht mehr gibt.
 * 4. Adresssperren ohne Ursache „empfaenger“ (aus der früheren Einordnung von
 *    422 als Bounce, Nachtrag Opus-Review B2) — sie gelten ohnehin nicht mehr.
 *    Mit `sperrenAufheben` (Betreiberschalter CENTRIC_ZUSTELL_SPERREN_AUFHEBEN=ja,
 *    nach einem Konfigurationsfix) alle Adresssperren.
 * Mit `trocken` wird nur gezählt (Vorschau-Modus des Datenschutzlaufs, WP-26).
 * @returns {Promise<{protokoll: number, kontingent: number, waisen: number, sperren: number, fehler: number}>}
 */
export async function zustellungAufraeumen(store, { jetzt = Date.now(), tage = 30, trocken = false, sperrenAufheben = false, bis = undefined, abbruch = /** @type {() => boolean} */ (() => false) } = {}) {
  const aus = { protokoll: 0, kontingent: 0, waisen: 0, sperren: 0, fehler: 0 };
  const grenze = jetzt - tage * 24 * 3600 * 1000;
  const stoppen = () => abbruch() || (Number.isFinite(bis) && Date.now() >= bis);
  const weg = async (k) => { if (!trocken) await store.delete(k).catch(() => { aus.fehler += 1; }); };

  if (stoppen()) return aus;
  try {
    const { blobs } = await store.list({ prefix: "zustellung:" });
    for (const b of blobs) {
      if (stoppen()) break;
      const st = await store.get(b.key, { type: "json" }).catch(() => null);
      if (!istObjekt(st)) { aus.fehler += 1; continue; }
      const z = Date.parse(st.zeit || "");
      if (!Number.isFinite(z) || z >= grenze) continue;
      aus.protokoll += 1;
      const teile = b.key.split(":");                       // zustellung:<raum>:<m>:<h>:<kanal>
      await weg(b.key);
      if (teile.length === 5) {
        await weg(`zustellwarte:${teile[1]}:${teile[2]}:${teile[3]}:${teile[4]}`);
        const claims = await store.list({ prefix: `zustellclaim:${teile[1]}:${teile[2]}:${teile[3]}:${teile[4]}:` });
        for (const c of claims.blobs) await weg(c.key);
      }
    }
  } catch { aus.fehler += 1; }

  if (stoppen()) return aus;
  try {
    const heute = kontingentTag(jetzt);
    const { blobs } = await store.list({ prefix: "zustellquote:" });
    for (const b of blobs) {
      if (stoppen()) break;
      const tag = /:(\d{4}-\d{2}-\d{2}):/.exec(b.key);
      if (tag && tag[1] < heute) { aus.kontingent += 1; await weg(b.key); }
    }
    if (!trocken) platzGrenze.clear();
  } catch { aus.fehler += 1; }

  if (stoppen()) return aus;
  try {
    const stande = new Map();
    const stand = async (raum) => {
      if (!stande.has(raum)) {
        const g = await bestandLesen(store, raum).catch(() => null);
        stande.set(raum, g && g.bestand ? g.bestand : undefined);
      }
      return stande.get(raum);
    };
    /* E-9: Bestätigungen und offene Codes (mailbest…) wie Sperren: Schlüssel mit h(person). */
    for (const praefix of ["push:", "unzustellbar:", "mailbest:", "mailbestcode:"]) {
      if (stoppen()) break;
      const { blobs } = await store.list({ prefix: praefix });
      for (const b of blobs) {
        if (stoppen()) break;
        const t = b.key.split(":");
        if (t.length !== 4) continue;                                 // push: alter Schlüssel — nie benutzt, bleibt
        if (praefix === "mailbestcode:") {                            // abgelaufener Code: weg
          const c = await store.get(b.key, { type: "json" }).catch(() => null);
          if (istObjekt(c) && Date.parse(c.ablauf || "") <= jetzt) { aus.waisen += 1; await weg(b.key); continue; }
        }
        const bestand = await stand(t[1]);
        if (bestand === undefined) continue;                          // Raum nicht lesbar: nichts folgern
        const m = (Array.isArray(bestand.mandanten) ? bestand.mandanten : []).find((x) => istObjekt(x) && gleichId(x.id, t[2]));
        const person = m && (Array.isArray(m.personen) ? m.personen : []).find((x) => istObjekt(x)
          && (praefix === "push:" ? gleichId(x.id, t[3]) : h(x.id) === t[3]));
        if (!m || !person || person.anonym === true) { aus.waisen += 1; await weg(b.key); }
      }
    }
  } catch { aus.fehler += 1; }

  if (stoppen()) return aus;
  try {
    const { blobs } = await store.list({ prefix: "unzustellbar:" });
    for (const b of blobs) {
      if (stoppen()) break;
      if (!(await store.getMetadata(b.key).catch(() => null))) continue;            // schon als Waise entfernt
      const sp = await store.get(b.key, { type: "json" }).catch(() => undefined);
      if (sp === undefined) { aus.fehler += 1; continue; }                          // nicht lesbar: nichts folgern
      if (sperrenAufheben || !istObjekt(sp) || sp.ursache !== "empfaenger") { aus.sperren += 1; await weg(b.key); }
    }
  } catch { aus.fehler += 1; }
  return aus;
}
