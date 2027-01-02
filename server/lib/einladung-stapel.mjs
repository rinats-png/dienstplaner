/* ==========================================================================
   STAPELEINLADUNG — die Leitung lädt viele Personen nacheinander ein (Schalter CENTRIC_EINLADUNG_STAPEL)

   Heute lädt die Leitung je Person einzeln ein. Die Bremse `einladung` (10 Einladungen je 10 Minuten je Raum, danach
   Sperre) bleibt unverändert; wer einen ganzen Betrieb einlädt, wartete bisher Stunden an der Maske. Hier gibt die
   Leitung EINMAL eine Auswahl frei (mit frischer Bestätigung wie bei der Einzeleinladung); der Server arbeitet sie
   danach als Warteschlange ab:

   - Eine Einladung entsteht über genau denselben Weg wie die Einzeleinladung (einladungAusstellen: Rollenprüfung,
     Mandantentrennung, „ein Zugang je Person“, zweite Leitung, Ersetzen älterer Einladungen, Protokoll).
   - Das Budget hält die Schlange selbst ein: Vor jedem Versuch fragt sie die Bremse lesend (schutz.mjs, bremseVorschau)
     und lässt einen Platz für die Leitung frei. Erst bei freiem Platz zählt sie einen echten Versuch. Die Bremse wird
     nie ausgelöst, ihre Zahlen ändern sich nicht, und was die Leitung nebenher von Hand einlädt, zählt im selben Fenster.
   - Der Link geht per E-Mail an die in der Personalliste hinterlegte Adresse der Person (lib/post.mjs, derselbe Weg
     wie alle Mails). Die Leitung bekommt das Token nie zu sehen; die Schlange speichert es nicht. Läuft der Versand
     in diesem Prozess gerade nicht, hält sie das Token nur im Arbeitsspeicher (höchstens eine Stunde) und versucht es
     wieder; nach einem Neustart entsteht beim nächsten Versuch eine neue Einladung (die ältere wird dabei ungültig:
     es gilt immer genau eine Einladung je Person).
   - Wo keine echte Mail hinausgehen darf (Demo- und Testräume ohne Freigabe CENTRIC_TESTRAUM_MAIL=ja, oder Versandweg
     nicht eingerichtet), arbeitet die Schlange als VORSCHAU: Sie prüft jede Person wie im Ernstfall und zeigt, wohin
     die Mail ginge (Adresse verkürzt) — stellt aber nichts aus, versendet nichts und verbraucht kein Budget.
   - Adressen: Ein Link geht immer nur an eine BESTÄTIGTE Adresse (lib/mailbestaetigung.mjs, adresseBestaetigt: die Person hat
     genau diese Adresse selbst bestätigt), unabhängig von CENTRIC_MAILBESTAETIGUNG; sonst steht die Person mit dem Grund in der
     Fehlerübersicht. Ohne diese Bedingung würde ein Tippfehler der Leitung einen Zugangslink an Fremde schicken. Wer noch keine
     bestätigte Adresse hat, wird einzeln eingeladen (Code persönlich übergeben).
   - Zustand: ein Eintrag je Betrieb in der Ablage (`einladungsstapel:<Raum>:<Betrieb>`), nur Kennungen, Stände und
     Gründe — keine Namen, keine Adressen, keine Token. Er überlebt einen Neustart; der Takt (server.mjs) setzt die
     Arbeit fort. Was beim Absturz in Arbeit war, kommt zurück in die Warteschlange.
   - Wiederholbar ohne Doppeleinladung: erledigte Personen (gesendet, übersprungen) werden nie noch einmal bearbeitet;
     „Wiederholen“ nimmt nur die mit Fehler. Wer inzwischen einen Zugang oder eine offene Einladung hat, wird
     übersprungen (außer die Leitung wählt „offene ersetzen“).

   Berechtigung: Die Schlange läuft unter der Berechtigung der startenden Person (Leitung mit Rollenvergabe). Sie hält
   an, sobald diese Person nicht mehr aktiv oder keine Leitung mehr ist, und nach 48 Stunden; jede Leitung des
   Betriebs kann abbrechen. Mandantentrennung: Der Eintrag gehört zu Raum und Betrieb der Sitzung; der Betrieb kommt nie
   aus dem Rumpf.
   ========================================================================== */

import { createHash, randomBytes } from "node:crypto";
import { unterRaumsperre } from "./raumsperre.mjs";
import { bestandLesenStreng } from "./bestand.mjs";
import { einladungAusstellen, einladungRechtePruefen, aktiverZugangVorhanden, personenMitZugang, personenMitOffenerEinladung, offeneEinladungen } from "./einladungen.mjs";
import { bremse, bremseVorschau, eigeneVermerkeZuruecknehmen, kennung as bremsKennung, protokoll } from "./schutz.mjs";
import { sendeMail, anwendungsAdresse, mailwegKonfiguriert } from "./post.mjs";
import { einladungMail } from "./email-design/vorlagen-konto.mjs";
import { adresseBestaetigt, personAdresse } from "./mailbestaetigung.mjs";
import { istTestOderDemoraum, testraumMailFrei, testraumMailTagMax, testraumMailGesamtMax } from "./testraum.mjs";
import { aktivePerson, geltendePerson } from "./personengueltig.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";
import { vertragLaufendFuerHintergrund } from "./vertragsstatus-ablage.mjs";
import { eigenerMandant } from "./rechte.mjs";
import { darfVergeben, vergebbareRollen } from "./rollenvergabe.mjs";
import { platzBeanspruchen, kontingentCacheLeeren } from "./versand.mjs";
import { kontingentTag } from "./zustellregeln.mjs";

export const STAPEL_PRAEFIX = "einladungsstapel:";
/** Höchstzahl der Personen je Stapel. */
export const STAPEL_MAX = 1000;
/** Plätze der Bremse `einladung`, die die Schlange der Leitung (Einzeleinladung) freihält. */
export const RESERVE = 1;
/** Ein Stapel läuft höchstens so lange; danach hält er an (die Leitung kann fortsetzen). */
export const STAPEL_LAUFZEIT_MS = 48 * 60 * 60 * 1000;
/** Was in Arbeit war und so lange nicht fertig wurde, kommt zurück in die Warteschlange. */
const ARBEIT_FRIST_MS = 3 * 60 * 1000;
/** Wiederholungen eines vorübergehenden Versandfehlers, dann steht die Person mit Fehler in der Übersicht. */
const VERSAND_VERSUCHE = 4;
const VERSAND_ABSTAND_MS = 90 * 1000;
/** Ein Token, das nur im Arbeitsspeicher auf den Versand wartet, höchstens so lange. */
const TOKEN_FRIST_MS = 60 * 60 * 1000;

/** @typedef {"wartet"|"laeuft"|"gesendet"|"vorschau"|"fehler"|"uebersprungen"|"abgebrochen"} PostenStand */

/** Gründe je Person — Kurzcode und Text für die Fehlerübersicht (nie eine Adresse, nie ein Token). */
export const GRUENDE = Object.freeze({
  "person-weg": "Die Person gibt es im Betrieb nicht mehr oder ist nicht aktiv.",
  "rolle-nicht-vergebbar": "Diese Rolle darf die Leitung nicht vergeben.",
  "hat-zugang": "Die Person hat schon einen Zugang.",
  "offene-einladung": "Für die Person liegt schon eine offene Einladung vor.",
  "keine-adresse": "In der Personalliste ist keine E-Mail-Adresse hinterlegt. Adresse eintragen, dann „Fehler wiederholen“ — oder die Person einzeln einladen.",
  "adresse-unbestaetigt": "Die E-Mail-Adresse der Person ist noch nicht bestätigt. Ein Einladungslink geht nur an bestätigte Adressen.",
  "zweite-leitung": "Die Person hatte schon einen Zugang mit zweitem Faktor. Dafür braucht es die Zustimmung einer weiteren Leitung — bitte einzeln einladen.",
  "versand-dauerhaft": "Die Adresse wurde vom Mailanbieter abgewiesen. Adresse prüfen, dann „Fehler wiederholen“.",
  "versand-temporaer": "Die Mail ließ sich mehrfach nicht zustellen. Später „Fehler wiederholen“.",
  "versand-unsicher": "Der Versandausgang ist unklar (Abbruch nach Übertragung). Bitte zuerst prüfen, ob die Mail angekommen ist, bevor erneut eingeladen wird.",
  "testraum-grenze": "Die Tagesgrenze für Mails aus einem Test- oder Demobetrieb ist erreicht. Morgen „Fehler wiederholen“.",
  "abgewiesen": "Der Server hat die Einladung abgewiesen.",
  "abgebrochen": "Der Stapel wurde abgebrochen.",
});

const STAPEL_GRUND = Object.freeze({
  "leitung-weg": "Die startende Person ist nicht mehr aktiv oder keine Leitung mehr. Eine Leitung kann den Stapel fortsetzen oder abbrechen.",
  "laufzeit": "Der Stapel läuft seit 48 Stunden. Eine Leitung kann ihn fortsetzen.",
  "mail-konfiguration": "Der Mailversand ist nicht richtig eingerichtet (Betreiber). Nach der Behebung kann die Leitung fortsetzen.",
  "bestaetigung-aufgehoben": "Der Betrieb ist nicht mehr eindeutig. Eine Leitung kann den Stapel abbrechen.",
});

/* ------------------------------ Prüfhaken --------------------------------- */

let mailWeg = sendeMail;
let mailEingerichtetWeg = () => mailwegKonfiguriert();
/** Nur für Prüfungen: der Versandweg und die Frage „ist ein Versandweg eingerichtet?“. Ohne Argument: Vorgabe. */
export function stapelMailWeg(f, eingerichtet) {
  mailWeg = typeof f === "function" ? f : sendeMail;
  mailEingerichtetWeg = typeof eingerichtet === "function" ? eingerichtet : () => mailwegKonfiguriert();
}

/** Token, die im Arbeitsspeicher auf den Versand warten: Schlüssel Stapel|Person → { token, bis }. Nie in der Ablage. */
const offeneToken = new Map();
const tokenSchluessel = (stapelId, person) => `${stapelId}|${person}`;
function tokenMerken(stapelId, person, token, jetzt) {
  offeneToken.set(tokenSchluessel(stapelId, person), { token, bis: jetzt + TOKEN_FRIST_MS });
  if (offeneToken.size > 2000) for (const [k, v] of offeneToken) if (v.bis < jetzt) offeneToken.delete(k);
}
function tokenHolen(stapelId, person, jetzt) {
  const k = tokenSchluessel(stapelId, person);
  const t = offeneToken.get(k);
  if (!t) return null;
  if (t.bis < jetzt) { offeneToken.delete(k); return null; }
  return t.token;
}
const tokenVergessen = (stapelId, person) => offeneToken.delete(tokenSchluessel(stapelId, person));
/** Nur für Prüfungen: Arbeitsspeicher leeren (Neustart simulieren). */
export const _tokenLeeren = () => offeneToken.clear();

/* ------------------------------ Hilfen ------------------------------------ */

const h = (...teile) => createHash("sha256").update(JSON.stringify(teile.map(String))).digest("hex");
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const personName = (p) => [p.vorname, p.nachname].filter(Boolean).join(" ").trim() || String(p.id);
const iso = (ms) => new Date(ms).toISOString();

export const stapelSchluessel = (raum, mandantId) => `${STAPEL_PRAEFIX}${encodeURIComponent(raum)}:${h(raum, mandantId).slice(0, 24)}`;
const sperreName = (raum) => `@einladungsstapel:${raum}`;

/** Die Kennung, unter der die Bremse `einladung` dieses Raums zählt (dieselbe wie bei der Einzeleinladung). */
const raumKennung = (raum) => bremsKennung(null, { bestand: raum });

/** Adresse für die Vorschau verkürzt: erster Buchstabe, Rest des Namens und der Domain bis auf die Endung verdeckt. */
export function adresseVerkuerzt(an) {
  const a = String(an || "");
  const at = a.lastIndexOf("@");
  if (at < 1) return "***";
  const dom = a.slice(at + 1);
  const punkt = dom.lastIndexOf(".");
  return `${a[0]}***@${dom[0] || "*"}***${punkt >= 0 ? dom.slice(punkt) : ""}`;
}

/** Wirkt für diesen Raum nur eine Vorschau? Gibt den Grund zurück oder null (echter Versand). */
export function vorschauGrund(raum, m) {
  if (istTestOderDemoraum(raum, m) && !testraumMailFrei()) return "demo";
  if (!mailEingerichtetWeg()) return "mail-nicht-eingerichtet";
  return null;
}
const VORSCHAU_TEXT = Object.freeze({
  "demo": "Demo- oder Testbetrieb: Es werden keine Einladungen ausgestellt und keine Mails an Dritte gesendet. Die Vorschau zeigt, wie der Ablauf wäre.",
  "mail-nicht-eingerichtet": "Der Mailversand ist (noch) nicht eingerichtet: Es werden keine Einladungen ausgestellt. Die Vorschau zeigt, wie der Ablauf wäre.",
});

/* ------------------------------ Ablage ------------------------------------ */

const lesen = (store, schluessel) => store.get(schluessel, { type: "json" });
const schreiben = (store, schluessel, wert) => store.setJSON(schluessel, wert);

/** Lesen und Schreiben des Eintrags eines Betriebs nacheinander (ein Prozess). */
const jeStapel = (raum, arbeit) => unterRaumsperre(sperreName(raum), arbeit);

/* ------------------------------ Prüfung der Personen ----------------------- */

/**
 * Wie weit ist jede einladbare Person? Nur lesend, keine Bremse, nichts wird ausgestellt.
 * Stand: einladbar | hat-zugang | offene-einladung | keine-adresse | adresse-unbestaetigt.
 * @returns {Promise<{ok: true, personen: Array<{id: string, name: string, rolle: string, stand: string}>, vorschau: string|null, auswahlStand: string}
 *   | {ok: false, status: number, fehler: string, grund: string}>}
 */
export async function kandidaten(store, { sitzung: s, bestand, jetzt = Date.now }) {
  /** @type {any} */
  const v = einladungRechtePruefen(s, bestand);
  if (!v.ok) return v;
  const { m, vergeber } = v;
  const heute = heuteBerlin(new Date(jetzt()));
  const erlaubt = new Set(vergebbareRollen(vergeber));
  const personen = (Array.isArray(m.personen) ? m.personen : [])
    .filter((p) => p && geltendePerson(m, p.id, heute) && erlaubt.has(p.rolle) && String(p.id) !== String(s.person));
  let hatZugang, offen;
  try {
    const ids = personen.map((p) => String(p.id));
    hatZugang = await personenMitZugang(store, { raum: s.bestand, bestand, mandantId: m.id, personen: ids });
    offen = new Set(await personenMitOffenerEinladung(store, { raum: s.bestand, mandantId: m.id, personen: ids }));
  } catch { return { ok: false, status: 503, fehler: "Die Zugänge lassen sich gerade nicht lesen. Bitte später erneut versuchen.", grund: "nicht lesbar" }; }
  const aus = [];
  for (const p of personen.slice(0, 5000)) {
    const id = String(p.id);
    let stand = "einladbar";
    if (hatZugang.has(id)) stand = "hat-zugang";
    else if (offen.has(id)) stand = "offene-einladung";
    else {
      try { stand = (await adressePruefen(store, { raum: s.bestand, m, p })) || "einladbar"; }
      catch { return { ok: false, status: 503, fehler: "Die Adressbestätigungen lassen sich gerade nicht lesen. Bitte später erneut versuchen.", grund: "nicht lesbar" }; }
    }
    aus.push({ id, name: personName(p), rolle: String(p.rolle), stand });
  }
  const vorschau = vorschauGrund(s.bestand, m);
  // Bei „alle außer …“ darf eine spätere Änderung keine weiteren Empfänger hinzufügen.
  // Auch Änderungen von Rolle, Zugangsstand oder Versandmodus erfordern eine neue Auswahl.
  const auswahlStand = h(s.bestand, m.id, s.person, vorschau, JSON.stringify(aus));
  return { ok: true, personen: aus, vorschau, auswahlStand };
}

/** Grund, warum der Link nicht an die Adresse dieser Person gehen darf, oder null. Wirft, wenn die Ablage nicht antwortet. */
async function adressePruefen(store, { raum, m, p }) {
  const an = personAdresse(p);
  if (!an) return "keine-adresse";
  if (!(await adresseBestaetigt(store, raum, m.id, p.id, an))) return "adresse-unbestaetigt";
  return null;
}

/* ------------------------------ Start -------------------------------------- */

const neueKennung = () => randomBytes(9).toString("base64url");

/**
 * Einen Stapel anlegen. Rechte und frische Bestätigung prüft der Aufrufer (Handler); hier gilt die Auswahl.
 * @param {any} store
 * @param {{ sitzung: any, bestand: any, personIds?: unknown, auswahlStand?: unknown, alle?: unknown, ausgenommen?: unknown, ersetzen?: unknown,
 *   k?: string, jetzt?: () => number }} o
 */
export async function stapelStarten(store, { sitzung: s, bestand, personIds, auswahlStand, alle, ausgenommen, ersetzen, k = "", jetzt = Date.now }) {
  const v = einladungRechtePruefen(s, bestand);
  if (!v.ok) return v;
  const { m } = v;
  const nein = (status, fehler, grund) => ({ ok: false, status, fehler, grund });
  const kand = await kandidaten(store, { sitzung: s, bestand, jetzt });
  if (!kand.ok) return kand;
  if (auswahlStand !== undefined && auswahlStand !== kand.auswahlStand) {
    return nein(409, "Die Auswahl hat sich geändert. Bitte zur Übersicht zurückkehren und die Personen erneut auswählen.", "auswahl veraltet");
  }
  const nachId = new Map(kand.personen.map((p) => [p.id, p]));
  let ids;
  if (alle === true) {
    const aus = new Set((Array.isArray(ausgenommen) ? ausgenommen : []).map(String));
    ids = kand.personen.filter((p) => !aus.has(p.id) && p.stand !== "hat-zugang" && (ersetzen === true || p.stand !== "offene-einladung"))
      .map((p) => p.id);
  } else {
    if (!Array.isArray(personIds) || !personIds.length) return nein(400, "Keine Personen ausgewählt.", "auswahl leer");
    if (personIds.some((x) => typeof x !== "string" || !x || x.length > 80)) return nein(400, "Die Auswahl ist ungültig.", "auswahl form");
    ids = [...new Set(personIds)];
  }
  if (!ids.length) return nein(400, "Keine Person zum Einladen: Alle haben schon einen Zugang oder eine offene Einladung.", "auswahl leer");
  if (ids.length > STAPEL_MAX) return nein(413, `Höchstens ${STAPEL_MAX} Personen je Stapel.`, "zu viele");
  const nun = jetzt();
  return jeStapel(s.bestand, async () => {
    const schluessel = stapelSchluessel(s.bestand, m.id);
    let alt;
    try { alt = await lesen(store, schluessel); } catch { return nein(503, "Der Stapel lässt sich gerade nicht lesen. Bitte später erneut versuchen.", "stapel nicht lesbar"); }
    if (objekt(alt) && (alt.status === "laeuft" || alt.status === "angehalten"))
      return nein(409, "Es läuft schon ein Stapel. Erst abbrechen oder warten, bis er fertig ist.", "stapel laeuft");
    const posten = ids.map((id) => {
      const p = nachId.get(id);
      const stand = p ? p.stand : null;
      const rolle = p ? p.rolle : "";
      if (!p) return { person: id, rolle, stand: "uebersprungen", grund: "person-weg" };
      if (stand === "hat-zugang") return { person: id, rolle, stand: "uebersprungen", grund: "hat-zugang" };
      if (stand === "offene-einladung" && ersetzen !== true) return { person: id, rolle, stand: "uebersprungen", grund: "offene-einladung" };
      if (stand === "keine-adresse" || stand === "adresse-unbestaetigt") return { person: id, rolle, stand: "fehler", grund: stand, versuche: 0 };
      return { person: id, rolle, stand: "wartet", versuche: 0 };
    });
    const offenPosten = posten.some((x) => x.stand === "wartet");
    const eintrag = {
      v: 1, id: neueKennung(), raum: s.bestand, mandantId: m.id,
      sitzung: { rolle: s.rolle, person: s.person ?? null, mandantId: m.id, betrieb: Number(s.betrieb ?? 0), bestand: s.bestand },
      gestartet: iso(nun), aktualisiert: iso(nun), status: offenPosten ? "laeuft" : "fertig", ersetzen: ersetzen === true,
      posten,
    };
    try { await schreiben(store, schluessel, eintrag); } catch { return nein(503, "Der Stapel ließ sich nicht anlegen. Bitte später erneut versuchen.", "stapel nicht schreibbar"); }
    await protokoll("einladung", k, "erfolg", `stapel gestartet · ${eintrag.id} · ${posten.length} Personen`, { rolle: s.rolle, person: s.person ?? null, mandantId: m.id });
    return { ok: true, id: eintrag.id };
  });
}

/* ------------------------------ Stand -------------------------------------- */

const ZAEHLER = ["wartet", "laeuft", "gesendet", "vorschau", "fehler", "uebersprungen", "abgebrochen"];

/** Anzahl je Stand. */
function zaehlen(posten) {
  const z = Object.fromEntries(ZAEHLER.map((x) => [x, 0]));
  for (const p of posten) z[p.stand] = (z[p.stand] || 0) + 1;
  return z;
}

/**
 * Der Stand für die Anzeige: Zähler, Fortschritt (x von y), geschätzte Restzeit, Fehlerübersicht je Person.
 * Namen kommen aus dem Bestand beim Anzeigen, nicht aus dem Eintrag.
 */
export async function stapelStand(store, { sitzung: s, bestand, jetzt = Date.now }) {
  const v = einladungRechtePruefen(s, bestand);
  if (!v.ok) return v;
  const { m } = v;
  let e;
  try { e = await lesen(store, stapelSchluessel(s.bestand, m.id)); }
  catch { return { ok: false, status: 503, fehler: "Der Stapel lässt sich gerade nicht lesen. Bitte später erneut versuchen.", grund: "stapel nicht lesbar" }; }
  if (!objekt(e) || e.raum !== s.bestand || e.mandantId !== m.id || !Array.isArray(e.posten)) return { ok: true, stapel: null };
  const z = zaehlen(e.posten);
  const gesamt = e.posten.length;
  const bearbeitet = gesamt - z.wartet - z.laeuft;
  const namen = new Map((Array.isArray(m.personen) ? m.personen : []).map((p) => [String(p.id), personName(p)]));
  const mitGrund = e.posten.filter((p) => ["fehler", "uebersprungen", "abgebrochen", "vorschau"].includes(p.stand)).map((p) => ({
    person: { id: p.person, name: namen.get(String(p.person)) || String(p.person) }, stand: p.stand, grund: p.grund || null,
    text: p.grund ? (GRUENDE[p.grund] || null) : null, ...(p.an ? { an: p.an } : {}), ...(p.am ? { am: p.am } : {}),
  }));
  const modusGrund = e.vorschauGrund || null;
  let restSekunden = null, naechster = null;
  if (e.status === "laeuft") {
    const rest = z.wartet + z.laeuft;
    if (modusGrund) restSekunden = Math.ceil(rest / 20) * 10;
    else {
      const b = await bremseVorschau("einladung", raumKennung(s.bestand), { reserve: RESERVE });
      const proFenster = Math.max(1, b.grenze - RESERVE);
      const frei = b.frei ? b.uebrig : 0;
      restSekunden = rest <= frei ? Math.ceil(rest * 3) : Math.ceil((rest - frei) / proFenster) * b.fenster + (b.frei ? 0 : b.wartet);
      if (!b.frei) naechster = iso(jetzt() + b.wartet * 1000);
    }
  }
  return { ok: true, stapel: {
    id: e.id, status: e.status, anhalt: e.anhaltGrund ? { grund: e.anhaltGrund, text: STAPEL_GRUND[e.anhaltGrund] || null } : null,
    modus: modusGrund ? { art: "vorschau", grund: modusGrund, text: VORSCHAU_TEXT[modusGrund] || null } : { art: "versand" },
    gestartet: e.gestartet, aktualisiert: e.aktualisiert, gesamt, bearbeitet, zaehler: z, restSekunden, naechster,
    posten: mitGrund.slice(0, STAPEL_MAX),
  } };
}

/* ------------------------------ Steuerung ---------------------------------- */

/** Fehler wiederholen, abbrechen, fortsetzen. Rechte prüft der Handler (Sitzung, Rolle) und hier einladungRechtePruefen. */
export async function stapelSteuern(store, { aktion, stapelId = undefined, sitzung: s, bestand, k = "", jetzt = Date.now }) {
  const v = einladungRechtePruefen(s, bestand);
  if (!v.ok) return v;
  const { m } = v;
  const nein = (status, fehler, grund) => ({ ok: false, status, fehler, grund });
  const wer = { rolle: s.rolle, person: s.person ?? null, mandantId: m.id };
  return jeStapel(s.bestand, async () => {
    const schluessel = stapelSchluessel(s.bestand, m.id);
    let e;
    try { e = await lesen(store, schluessel); } catch { return nein(503, "Der Stapel lässt sich gerade nicht lesen. Bitte später erneut versuchen.", "stapel nicht lesbar"); }
    if (!objekt(e) || e.raum !== s.bestand || e.mandantId !== m.id || !Array.isArray(e.posten)) return nein(404, "Es gibt keinen Stapel.", "kein stapel");
    if (stapelId !== undefined && stapelId !== e.id) {
      return nein(409, "Ein anderer Stapel liegt vor. Bitte aktualisieren Sie die Übersicht.", "stapel gewechselt");
    }
    const nun = jetzt();
    if (aktion === "abbrechen") {
      if (e.status !== "laeuft" && e.status !== "angehalten") return { ok: true, geaendert: 0 };
      let n = 0;
      for (const p of e.posten) if (p.stand === "wartet" || p.stand === "laeuft") { p.stand = "abgebrochen"; p.grund = "abgebrochen"; n += 1; tokenVergessen(e.id, p.person); }
      e.status = "abgebrochen"; e.aktualisiert = iso(nun); delete e.anhaltGrund;
      await schreiben(store, schluessel, e);
      await protokoll("einladung", k, "erfolg", `stapel abgebrochen · ${e.id} · ${n} nicht mehr bearbeitet`, wer);
      return { ok: true, geaendert: n };
    }
    if (aktion === "wiederholen") {
      if (e.status === "abgebrochen") return nein(409, "Der Stapel wurde abgebrochen. Bitte einen neuen starten.", "stapel abgebrochen");
      let n = 0;
      for (const p of e.posten) if (p.stand === "fehler") { p.stand = "wartet"; p.versuche = 0; delete p.grund; delete p.naechster; n += 1; }
      if (!n) return { ok: true, geaendert: 0 };
      /* Die Berechtigung geht auf die wiederholende Leitung über (analog zu fortsetzen). */
      e.sitzung = { rolle: s.rolle, person: s.person ?? null, mandantId: m.id, betrieb: Number(s.betrieb ?? 0), bestand: s.bestand };
      e.status = "laeuft"; e.aktualisiert = iso(nun); delete e.anhaltGrund; delete e.naechster; e.gestartet = e.gestartet || iso(nun);
      e.laufStart = nun;
      await schreiben(store, schluessel, e);
      await protokoll("einladung", k, "erfolg", `stapel: ${n} Fehler wiederholt · ${e.id}`, wer);
      return { ok: true, geaendert: n };
    }
    if (aktion === "fortsetzen") {
      if (e.status !== "angehalten") return { ok: true, geaendert: 0 };
      /* Die Berechtigung geht auf die fortsetzende Person über: Sie ist jetzt die, deren Rechte gelten. */
      e.sitzung = { rolle: s.rolle, person: s.person ?? null, mandantId: m.id, betrieb: Number(s.betrieb ?? 0), bestand: s.bestand };
      e.status = e.posten.some((p) => p.stand === "wartet" || p.stand === "laeuft") ? "laeuft" : "fertig";
      e.aktualisiert = iso(nun); e.laufStart = nun; delete e.anhaltGrund; delete e.naechster;
      await schreiben(store, schluessel, e);
      await protokoll("einladung", k, "erfolg", `stapel fortgesetzt · ${e.id}`, wer);
      return { ok: true, geaendert: 1 };
    }
    return nein(400, "Unbekannte Aktion.", "aktion");
  });
}

/* ------------------------------ Lauf (Takt) ---------------------------------- */

function mailText(m, p, link) {
  const betrieb = String(m.name || "CENTRIC").replace(/[\r\n]+/g, " ").slice(0, 120);
  const vorname = String(p.vorname || "").replace(/[\r\n]+/g, " ").slice(0, 60);
  return einladungMail({ name: vorname, betrieb, link, fristTage: 7 });
}

const istNochLaeuft = (store, schluessel, stapelId, raum) => jeStapel(raum, async () => {
  const frisch = await lesen(store, schluessel);
  return objekt(frisch) && frisch.id === stapelId && frisch.status === "laeuft";
});

/** Das Ergebnis eines Postens in den Eintrag schreiben (unter der Sperre, gegen den frisch gelesenen Eintrag). */
async function postenSetzen(store, schluessel, stapelId, person, aenderung, { jetzt, kopf = {} } = /** @type {any} */ ({})) {
  const e = await lesen(store, schluessel);
  if (!objekt(e) || e.id !== stapelId) return null;
  const p = e.posten.find((x) => x.person === person);
  if (p) {
    /* Ein abgebrochener Stapel behält, was geschehen ist: Eine Person, die gerade noch hinausging, steht als gesendet. */
    const nurZeigen = e.status === "abgebrochen" && p.stand === "abgebrochen" && !["gesendet", "vorschau"].includes(aenderung.stand);
    if (!nurZeigen) Object.assign(p, aenderung);
  }
  Object.assign(e, kopf);
  e.aktualisiert = iso(jetzt);
  if (e.status === "laeuft" && !e.posten.some((x) => x.stand === "wartet" || x.stand === "laeuft")) e.status = "fertig";
  await schreiben(store, schluessel, e);
  return e;
}

/**
 * Einen Posten bearbeiten. Gibt zurück, ob die Schlange weitermachen darf (`weiter`) oder warten muss (`warte` in
 * Sekunden bzw. `halt` mit Grund des Anhaltens).
 */
async function postenBearbeiten(store, e, p, { jetzt, mail = mailWeg }) {
  const nun = jetzt();
  const schluessel = stapelSchluessel(e.raum, e.mandantId);
  const setzen = (aenderung, kopf) => jeStapel(e.raum, () => postenSetzen(store, schluessel, e.id, p.person, aenderung, { jetzt: nun, kopf }));
  const zurueck = (sekunden, extra = {}) => setzen({ stand: "wartet", naechster: nun + sekunden * 1000, ...extra });
  const fehler = (grund, extra = {}) => setzen({ stand: "fehler", grund, am: iso(nun), ...extra });
  const s = e.sitzung;
  let gelesen;
  try { gelesen = await bestandLesenStreng(store, e.raum); } catch { await zurueck(60); return { warte: 60 }; }
  const bestand = gelesen && gelesen.bestand;
  const m = bestand ? eigenerMandant(bestand, s) : null;
  if (!m || m.id !== e.mandantId) { tokenVergessen(e.id, p.person); return { halt: "bestaetigung-aufgehoben" }; }
  const heute = heuteBerlin(new Date(nun));
  if (!(await vertragLaufendFuerHintergrund(store, e.raum, e.mandantId, heute))) {
    tokenVergessen(e.id, p.person);
    return { halt: "bestaetigung-aufgehoben" };
  }
  /* Die startende Person: aktiv, Leitung mit Rollenvergabe (dieselbe Prüfung wie beim Einzeleinladen). */
  const rechte = einladungRechtePruefen(s, bestand);
  if (!rechte.ok || !s.person || !aktivePerson(m, s.person, heute)) { tokenVergessen(e.id, p.person); return { halt: "leitung-weg" }; }

  const person = geltendePerson(m, p.person, heute);
  if (!person) { tokenVergessen(e.id, p.person); await setzen({ stand: "uebersprungen", grund: "person-weg", am: iso(nun) }); return { weiter: true }; }
  if (!darfVergeben(rechte.vergeber, person.rolle, null).ok) { tokenVergessen(e.id, p.person); await setzen({ stand: "uebersprungen", grund: "rolle-nicht-vergebbar", am: iso(nun) }); return { weiter: true }; }
  let adresseProblem;
  try { adresseProblem = await adressePruefen(store, { raum: e.raum, m, p: person }); }
  catch { await zurueck(60); return { warte: 60 }; }
  if (adresseProblem) { tokenVergessen(e.id, p.person); await fehler(adresseProblem); return { weiter: true }; }
  const an = personAdresse(person);

  /* Vorschau: prüfen und zeigen, nichts ausstellen, kein Budget. */
  const vorschau = vorschauGrund(e.raum, m);
  if (vorschau) {
    tokenVergessen(e.id, p.person);
    await setzen({ stand: "vorschau", an: adresseVerkuerzt(an), am: iso(nun) }, { vorschauGrund: vorschau });
    return { weiter: true };
  }

  const k = raumKennung(e.raum);
  const wer = { rolle: s.rolle, person: s.person, mandantId: m.id };
  let token = tokenHolen(e.id, p.person, nun);
  let ausgestellt = null;
  if (token) {
    /* Ein im Arbeitsspeicher wartendes Token nur versenden, solange kein Zugang entstand und genau diese Einladung
       noch unverändert (selbe Rolle, nicht widerrufen/ersetzt) offen ist. */
    let zugangDa, offen;
    try {
      zugangDa = await aktiverZugangVorhanden(store, { raum: e.raum, bestand, mandantId: m.id, person: String(p.person) });
      offen = p.einladung ? await offeneEinladungen(store, { raum: e.raum, mandantId: m.id, personId: String(p.person), jetzt }) : null;
    } catch { await zurueck(60); return { warte: 60 }; }
    if (zugangDa) {
      tokenVergessen(e.id, p.person);
      await setzen({ stand: "uebersprungen", grund: "hat-zugang", am: iso(nun) });
      return { weiter: true };
    }
    if (offen) {
      const eintrag = offen.find((x) => x.id === p.einladung);
      if (!eintrag) {
        tokenVergessen(e.id, p.person);
        if (offen.some((x) => x.id !== p.einladung)) await setzen({ stand: "uebersprungen", grund: "offene-einladung", am: iso(nun) });
        else await fehler("abgewiesen");
        return { weiter: true };
      }
      if (eintrag.rolle !== String(person.rolle)) {
        tokenVergessen(e.id, p.person);
        await fehler("abgewiesen");
        return { weiter: true };
      }
    }
  }
  if (!token) {
    /* Ohne ausdrückliches „ersetzen“ darf keine fremde/inzwischen ausgestellte offene Einladung still widerrufen werden
       (auch nach wiederholen); eine nur von diesem Posten selbst zuvor ausgestellte, noch unversendete Einladung
       (p.einladung, z. B. nach RAM-Token-Ablauf oder Adresswiderruf) darf derselbe Stapel erneuern. */
    if (e.ersetzen !== true) {
      let offen;
      try { offen = await offeneEinladungen(store, { raum: e.raum, mandantId: m.id, personId: String(p.person), jetzt }); }
      catch { await zurueck(60); return { warte: 60 }; }
      const fremd = p.einladung ? offen.some((x) => x.id !== p.einladung) : offen.length > 0;
      if (fremd) {
        await setzen({ stand: "uebersprungen", grund: "offene-einladung", am: iso(nun) });
        return { weiter: true };
      }
    }
    /* Budget: erst lesend fragen, dann erst zählen. Die Bremse löst die Schlange nie aus. */
    const b = await bremseVorschau("einladung", k, { reserve: RESERVE });
    if (!b.frei) { await zurueck(b.wartet); return { warte: b.wartet }; }
  }

  /* Test- und Demoräume mit Freigabe (CENTRIC_TESTRAUM_MAIL=ja): dieselben Tagesgrenzen wie jede Mail von dort (SI-P3).
     VOR dem Ausstellen prüfen/beanspruchen, damit bei erschöpfter Quote keine verwaiste Einladung entsteht. */
  /** @type {Array<{ schluessel: string }>} */
  const testraumPlaetze = [];
  const plaetzeFrei = async () => {
    for (const q of testraumPlaetze) await store.delete(q.schluessel).catch(() => {});
    if (testraumPlaetze.length) kontingentCacheLeeren();
  };
  if (istTestOderDemoraum(e.raum, m)) {
    try {
      const tag = kontingentTag(nun);
      const pl = await platzBeanspruchen(store, `zustellquote:${e.raum}:raum:${tag}:mail:testraum:`, testraumMailTagMax());
      if (pl) testraumPlaetze.push(pl);
      const gesamt = pl ? await platzBeanspruchen(store, `zustellquote:_testraeume:alle:${tag}:mail:testraum:`, testraumMailGesamtMax()) : null;
      if (gesamt) testraumPlaetze.push(gesamt);
      if (!pl || !gesamt) {
        await plaetzeFrei();
        tokenVergessen(e.id, p.person);
        await fehler("testraum-grenze");
        return { weiter: true };
      }
    } catch {
      await plaetzeFrei();
      await zurueck(60);
      return { warte: 60 };
    }
  }

  if (!token) {
    if (!(await istNochLaeuft(store, schluessel, e.id, e.raum))) {
      await plaetzeFrei();
      tokenVergessen(e.id, p.person);
      return { weiter: true };
    }
    const z = await bremse("einladung", k);
    if (z.fehler) { await eigeneVermerkeZuruecknehmen(z); await plaetzeFrei(); await zurueck(60); return { warte: 60 }; }
    if (!z.frei) { await plaetzeFrei(); await zurueck(z.wartet); return { warte: z.wartet }; }
    /** @type {any} */
    const r = await einladungAusstellen(store, { sitzung: s, bestand, personId: String(p.person), k, jetzt });
    if (!r.ok) {
      await plaetzeFrei();
      const code = r.status === 409 && /schon einen Zugang/.test(r.fehler) ? "hat-zugang"
        : r.status === 404 ? "person-weg" : r.status === 403 && "zweiteLeitung" in r ? "zweite-leitung" : null;
      if (code === "hat-zugang" || code === "person-weg") { await setzen({ stand: "uebersprungen", grund: code, am: iso(nun) }); return { weiter: true }; }
      if (code === "zweite-leitung") { await fehler(code); await protokoll("einladung", k, "abgewiesen", `stapel: ${r.grund}`, wer); return { weiter: true }; }
      if (r.status === 503 || r.status === 429) { await zurueck(60); return { warte: 60 }; }
      await protokoll("einladung", k, "abgewiesen", `stapel: ${r.grund}`, wer);
      await fehler("abgewiesen", { hinweis: String(r.fehler || "").slice(0, 200) });
      return { weiter: true };
    }
    token = r.einladung;
    ausgestellt = r;
    tokenMerken(e.id, p.person, token, nun);
    await protokoll("einladung", k, "erfolg", `ausgestellt (${r.rolle}) · ${r.id} · Stapel`, wer);
  }

  if (!(await istNochLaeuft(store, schluessel, e.id, e.raum))) {
    await plaetzeFrei();
    tokenVergessen(e.id, p.person);
    return { weiter: true };
  }
  const link = `${anwendungsAdresse()}/einladung#einladung=${encodeURIComponent(token)}`;
  const { betreff, text, html, inlineBilder } = mailText(m, person, link);
  const id = ausgestellt ? ausgestellt.id : (p.einladung || "");
  const istUnsicher = (x) => !!x && (
    x.unsicher === true
    || x.klasse === "unsicher"
    || x.code === "VERSAND_UNSICHER"
    || x.code === "VERSAND_UNSICHER_GESPERRT"
  );
  /** @type {any} */
  const antwort = await Promise.resolve(mail(an, betreff, text, {
    idempotenz: `stapel-${e.id}-${h(p.person).slice(0, 12)}-${id}`,
    html,
    inlineBilder,
  }))
    .catch((err) => ({ ok: false, klasse: "temporaer", ...(istUnsicher(err) ? { unsicher: true } : {}) }));
  if (antwort && antwort.ok) {
    tokenVergessen(e.id, p.person);
    await setzen({ stand: "gesendet", am: iso(nun), einladung: id || undefined, an: adresseVerkuerzt(an), grund: undefined, naechster: undefined });
    return { weiter: true };
  }
  const klasse = antwort && antwort.klasse;
  if (istUnsicher(antwort)) {
    tokenVergessen(e.id, p.person);
    await fehler("versand-unsicher", { versuche: (p.versuche || 0) + 1, einladung: id || undefined });
    return { weiter: true };
  }
  if (klasse === "konfiguration") { await plaetzeFrei(); await zurueck(60, { einladung: id || undefined }); return { halt: "mail-konfiguration" }; }
  if (klasse === "dauerhaft") { tokenVergessen(e.id, p.person); await fehler("versand-dauerhaft", { einladung: id || undefined }); return { weiter: true }; }
  const versuche = (p.versuche || 0) + 1;
  if (versuche >= VERSAND_VERSUCHE) { tokenVergessen(e.id, p.person); await fehler("versand-temporaer", { versuche }); return { weiter: true }; }
  await zurueck(Math.round(VERSAND_ABSTAND_MS / 1000), { versuche, einladung: id || undefined });
  return { weiter: true };
}

/**
 * Ein Durchgang der Schlange über alle Stapel dieser Ablage (aufgerufen aus server.mjs im Takt, und von Prüfungen).
 * Je Stapel höchstens `proStapel` Personen und höchstens bis `bis`; Fehler eines Stapels nehmen die anderen nicht mit.
 * @returns {Promise<{ stapel: number, bearbeitet: number, fehler: number }>}
 */
export async function stapelLauf(store, { jetzt = Date.now, bis = Infinity, proStapel = 25, mail = mailWeg, abbruch = /** @type {() => boolean} */ (() => false) } = {}) {
  const aus = { stapel: 0, bearbeitet: 0, fehler: 0 };
  if (abbruch() || jetzt() >= bis) return aus;
  let liste;
  try { liste = (await store.list({ prefix: STAPEL_PRAEFIX })).blobs; } catch { aus.fehler += 1; return aus; }
  for (const b of liste) {
    if (abbruch() || jetzt() >= bis) break;
    try {
      const n = await stapelDurchgang(store, b.key, { jetzt, bis, proStapel, mail, abbruch });
      if (n >= 0) { aus.stapel += 1; aus.bearbeitet += n; }
    } catch (e) {
      aus.fehler += 1;
      console.error("Stapeleinladung:", e && e.message ? e.message : e);
    }
  }
  return aus;
}

async function stapelDurchgang(store, schluessel, { jetzt, bis, proStapel, mail, abbruch = () => false }) {
  const nun0 = jetzt();
  /* Anhalten und liegengebliebene Posten zurückholen — kurz unter der Sperre. */
  const vorbereitet = await (async () => {
    const e0 = await lesen(store, schluessel);
    if (!objekt(e0) || e0.status !== "laeuft" || !Array.isArray(e0.posten)) return null;
    return jeStapel(e0.raum, async () => {
      const e = await lesen(store, schluessel);
      if (!objekt(e) || e.status !== "laeuft") return null;
      let geaendert = false;
      for (const p of e.posten) {
        if (p.stand === "laeuft" && !(p.angefangen > nun0 - ARBEIT_FRIST_MS)) { p.stand = "wartet"; geaendert = true; }
      }
      const start = Number.isFinite(e.laufStart) ? e.laufStart : Date.parse(e.gestartet);
      if (!Number.isFinite(start) || nun0 - start > STAPEL_LAUFZEIT_MS) {
        e.status = "angehalten"; e.anhaltGrund = "laufzeit"; e.aktualisiert = iso(nun0); geaendert = true;
      }
      if (geaendert) await schreiben(store, schluessel, e);
      return e.status === "laeuft" ? e : null;
    });
  })();
  if (!vorbereitet) return -1;
  let n = 0;
  while (n < proStapel && !abbruch() && jetzt() < bis) {
    /* Den nächsten fälligen Posten übernehmen. */
    const nun = jetzt();
    const gewaehlt = await jeStapel(vorbereitet.raum, async () => {
      const e = await lesen(store, schluessel);
      if (!objekt(e) || e.id !== vorbereitet.id || e.status !== "laeuft") return null;
      if (e.naechster > nun) return null;
      const p = e.posten.find((x) => x.stand === "wartet" && !(x.naechster > nun));
      if (!p) {
        if (!e.posten.some((x) => x.stand === "wartet" || x.stand === "laeuft")) { e.status = "fertig"; e.aktualisiert = iso(nun); await schreiben(store, schluessel, e); }
        return null;
      }
      p.stand = "laeuft"; p.angefangen = nun;
      await schreiben(store, schluessel, e);
      return { e, p: { ...p } };
    });
    if (!gewaehlt) break;
    const r = await postenBearbeiten(store, gewaehlt.e, gewaehlt.p, { jetzt, mail });
    n += 1;
    if (r.halt) {
      const halt = r.halt;
      await jeStapel(vorbereitet.raum, async () => {
        const e = await lesen(store, schluessel);
        if (objekt(e) && e.id === vorbereitet.id && e.status === "laeuft") {
          e.status = "angehalten"; e.anhaltGrund = halt; e.aktualisiert = iso(jetzt());
          await schreiben(store, schluessel, e);
        }
      });
      await protokoll("einladung", raumKennung(vorbereitet.raum), "gebremst", `stapel angehalten · ${vorbereitet.id} · ${halt}`);
      break;
    }
    if (r.warte) {
      await jeStapel(vorbereitet.raum, async () => {
        const e = await lesen(store, schluessel);
        if (objekt(e) && e.id === vorbereitet.id && e.status === "laeuft") {
          e.naechster = jetzt() + r.warte * 1000;
          e.aktualisiert = iso(jetzt());
          await schreiben(store, schluessel, e);
        }
      });
      break;
    }
  }
  return n;
}
