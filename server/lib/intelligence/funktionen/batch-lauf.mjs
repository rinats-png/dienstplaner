/* ==========================================================================
   INTELLIGENCE — BATCH-INFRASTRUKTUR (WP-I29 Teil 1, nur Attrappe, Schalter AUS)

   Ein Batch-Auftrag führt eine BEGRENZTE Menge voneinander unabhängiger Intelligence-Anfragen (z. B. je Tag oder
   je Einheit) deterministisch durch das vorhandene Gateway (WP-I13) aus. Er ist die Grundlage für F4, F11 und F12;
   diese Funktionen selbst sind NICHT Teil dieses Pakets. Kein Netz, kein Anbieter, keine Verdrahtung (kein
   process.env, keine Route, kein Eintrag in server.mjs): wer den Lauf nutzt, übergibt alles ausdrücklich.

   Reihenfolge von `starten(sitzung, spec)` (jede Stufe verweigert im Zweifel, vor allem, was Kosten betrifft):
   1  Schalter: gatewayAn(schalter) — Vorgabe AUS → KI_AUS, kein Gateway-Aufruf.
   2  Sitzung (Rolle, Person, Bestand) und Spec streng geprüft (geschlossenes Schema, Obergrenzen) → KI_EINGABE.
   3  Je Eintrag: Funktion bekannt, ohne Fremdtext, Rolle laut Positivliste (Betriebsrat/Betreiber nie), und die
      Rolle ist leitung oder planer (Batch ist ein Planungswerkzeug), Funktion freigegeben → KI_FUNKTION/KI_ROLLE.
   4  Idempotenz: gleicher Schlüssel + gleiche Spec (im selben Bestand/Betrieb/Person) → derselbe Auftrag, keine
      zweite Ausführung; gleicher Schlüssel + andere Spec → KI_EINGABE.
   5  Kontingent VOR dem Start: reicht der Rest der Monats-Credits, des Tagesanteils je Betrieb, des Plattform-Tagesbudgets
      und des €-Budgets (kostenMaxJeStufe(1) je Eintrag, Pflicht) für die Mindestkosten (1 Credit je Eintrag)
      nicht, startet nichts (status "kontingent_zu_knapp", null Gateway-Aufrufe); ebenso vor JEDEM Eintrag.
   6  Ausführung: Einträge in Reihenfolge, höchstens `parallel` gleichzeitig. Jeder Eintrag läuft für sich: sein
      Fehler landet nur in seinem Ergebnis (Fehlercode, nie Text), nie in einem anderen.
   7  Abbruchgründe (beenden den Auftrag mit klarem Status, restliche Einträge "nicht_ausgefuehrt"): Kontingent oder
      Limit des Gateways erreicht, Notschalter/Pause, `abbrechen()`, Frist abgelaufen.

   FAKTEN: Jeder Eintrag geht als gewöhnliche Anfrage durch gateway.ausfuehren → faktenpaketBilden (Rollensicht ∩
   Positivliste, Alias, Leck-Prüfung). Gesundheits-, Abwesenheits- und Betriebsratsdaten sind damit wie bei jeder
   Einzelanfrage von Konstruktion aus ausgeschlossen; der Batch liest keinen Bestand selbst.

   ERGEBNISSE: nur im Speicher dieses Prozesses (höchstens MAX_AUFTRAEGE Aufträge, älteste fertige zuerst verdrängt),
   abrufbar nur für dieselbe Person im selben Bestand/Betrieb. Das Format des Ergebnis-Speichers (WP-I14) ist je
   Einzelanfrage über den Fingerprint gebildet und passt nicht für eine Auftragssammlung; das Gateway legt – falls
   ihm ein Ergebnis-Speicher übergeben wurde – seine Einträge selbst an. Dieses Modul schreibt NICHTS (kein Store,
   keine Datei, kein Bestand) und protokolliert NICHTS (keine Inhalte; der Fortschritt besteht nur aus Zählern).
   Ohne Gateway ("Anbieter aus") ist jeder Eintrag "nicht_verfuegbar", ohne Aufruf.
   ========================================================================== */
import { createHash, randomBytes } from "node:crypto";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { pruefeAnfrage } from "../schemas.mjs";
import { gatewayAn, SCHALTER_AUS } from "../gateway/schalter.mjs";
import { kanonisch } from "../gateway/kanonisch.mjs";
import { GatewayFehler } from "../gateway/codes.mjs";
import { KiFehler } from "../fehler.mjs";
import { erzeugeGeminiFunktionsDispatcher } from "../transport/gemini-dispatcher.mjs";

export const BATCH_GRENZEN = Object.freeze({
  eintraege: 50, bytes: 64 * 1024, parallel: 2, maxCredits: 500, fristMinMs: 1_000, fristMaxMs: 600_000, fristVorgabeMs: 120_000,
  auftraege: 200, jeBetrieb: 10, jePerson: 5, ttlMs: 3_600_000, schluesselMuster: /^[A-Za-z0-9_-]{8,64}$/,
});
/** Rollen, die Batch-Aufträge starten dürfen (zusätzlich zur Positivliste je Funktion). */
export const BATCH_ROLLEN = Object.freeze(["leitung", "planer"]);
/** Mindestkosten je Eintrag in Credits (Stufe 1 „einfach“, credits.mjs; die IE gibt es nicht mehr). */
export const MIN_CREDITS_JE_EINTRAG = 1;

export const BATCH_STATUS = Object.freeze(["laeuft", "fertig", "abgebrochen", "frist_abgelaufen", "kontingent_erreicht",
  "kontingent_zu_knapp", "limit_erreicht", "ausgeschaltet", "nicht_mehr_berechtigt"]);
const ENDE_GRUND_CODES = new Set(["KI_KONTINGENT", "KI_LIMIT", "KI_AUS", "KI_PAUSIERT"]);
const FEHLER_CODES = new Set(["KI_NICHT_ANGEMELDET", "KI_ROLLE", "KI_FUNKTION", "KI_EINGABE", "KI_NICHT_GEFUNDEN", "KI_LECK", "KI_ALIAS_SCHLUESSEL",
  "KI_ALIAS_UNBEKANNT", "KI_PRUEFER", "KI_INTERN", "KI_AUS", "KI_PAUSIERT", "KI_LIMIT", "KI_KONTINGENT", "KI_GROESSE", "KI_ZEIT", "KI_ANBIETER",
  "KI_NICHT_FREIGEGEBEN", "KI_AUDIT"]);

const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const nurSchluessel = (o, erlaubt) => Object.keys(o).every((k) => erlaubt.includes(k));
const ganz = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const eingabeFehler = () => new KiFehler("KI_EINGABE", "Anfrage ungültig.");
const hash = (w) => createHash("sha256").update(kanonisch(w)).digest("hex");

/** Streng prüfen, nichts übernehmen, was nicht im Schema steht. Wirft KI_EINGABE. */
export function batchSpecLesen(spec) {
  if (!istObj(spec) || !nurSchluessel(spec, ["schluessel", "eintraege", "maxCredits", "fristMs", "parallel"])) throw eingabeFehler();
  if (typeof spec.schluessel !== "string" || !BATCH_GRENZEN.schluesselMuster.test(spec.schluessel)) throw eingabeFehler();
  if (!Array.isArray(spec.eintraege) || spec.eintraege.length < 1 || spec.eintraege.length > BATCH_GRENZEN.eintraege) throw eingabeFehler();
  if (spec.maxCredits !== undefined && !ganz(spec.maxCredits, 1, BATCH_GRENZEN.maxCredits)) throw eingabeFehler();
  if (spec.fristMs !== undefined && !ganz(spec.fristMs, BATCH_GRENZEN.fristMinMs, BATCH_GRENZEN.fristMaxMs)) throw eingabeFehler();
  if (spec.parallel !== undefined && !ganz(spec.parallel, 1, BATCH_GRENZEN.parallel)) throw eingabeFehler();
  let groesse;
  try { groesse = Buffer.byteLength(JSON.stringify(spec), "utf8"); } catch { throw eingabeFehler(); }
  if (groesse > BATCH_GRENZEN.bytes) throw eingabeFehler();
  const eintraege = spec.eintraege.map((e) => {
    if (!istObj(e) || !nurSchluessel(e, ["funktion", "eingabe", "bezug"])) throw eingabeFehler();
    const anfrage = { funktion: e.funktion, eingabe: e.eingabe, ...(e.bezug !== undefined ? { bezug: e.bezug } : {}) };
    if (!pruefeAnfrage(anfrage).ok) throw eingabeFehler();
    return anfrage;
  });
  return { schluessel: spec.schluessel, eintraege, maxCredits: spec.maxCredits ?? null, fristMs: spec.fristMs ?? BATCH_GRENZEN.fristVorgabeMs,
    parallel: spec.parallel ?? 1 };
}

/**
 * Adaptiert einen Funktions-Dispatcher (erzeugeGeminiFunktionsDispatcher) auf das Gateway-Interface des Batch-Laufs.
 * Geschlossenes Gate → Rückfall mit KI_AUS (0 Aufrufe); Abbruchcodes werden unverändert weitergereicht.
 * @param {{ status: () => any, ausfuehren: Function }} dispatcher
 */
export function erzeugeBatchDispatcherAdapter(dispatcher) {
  if (!dispatcher || typeof dispatcher.status !== "function" || typeof dispatcher.ausfuehren !== "function") return null;
  return Object.freeze({
    async ausfuehren(sitzung, anfrage) {
      try {
        const st = dispatcher.status();
        if (!st || st.bereit !== true) return { status: "rueckfall", rueckfall: { code: "KI_AUS" } };
        const r = await dispatcher.ausfuehren({ funktion: anfrage && anfrage.funktion, sitzung, anfrage });
        if (r && r.ok === true && r.modus === "gemini_gateway") {
          if (istObj(r.ergebnis)) {
            const g = r.ergebnis;
            if (g.status === "rueckfall") return g;
            if (g.status === "fertig" && istObj(g.ergebnis) && istObj(g.kennzeichnung)) {
              const k = g.kennzeichnung;
              const keys = Object.keys(g.ergebnis);
              const felderOk = keys.length > 0 && keys.every((f) => f === "text" || f === "bausteine");
              const textOk = !("text" in g.ergebnis) || (typeof g.ergebnis.text === "string" && g.ergebnis.text.trim().length > 0 && [...g.ergebnis.text].length <= 4000);
              const bausteineOk = !("bausteine" in g.ergebnis)
                || (Array.isArray(g.ergebnis.bausteine)
                  && g.ergebnis.bausteine.length <= 100
                  && g.ergebnis.bausteine.every((b) => istObj(b) && typeof b.id === "string" && /^[A-Za-z0-9_.:-]{1,64}$/.test(b.id)
                    && nurSchluessel(b, ["id", "parameter"])
                    && (b.parameter === undefined || (Array.isArray(b.parameter) && b.parameter.length <= 20
                      && b.parameter.every((p) => istObj(p) && typeof p.name === "string" && /^[a-z][a-zA-Z0-9_]{0,39}$/.test(p.name)
                        && nurSchluessel(p, ["name", "wert"])
                        && (typeof p.wert === "string" || (typeof p.wert === "number" && Number.isFinite(p.wert)) || typeof p.wert === "boolean"))))));
              const inhaltDa = ("text" in g.ergebnis) || (Array.isArray(g.ergebnis.bausteine) && g.ergebnis.bausteine.length > 0);
              if (felderOk && textOk && bausteineOk && inhaltDa && k.kiGestuetzt === true && k.entwurf === true && k.veroeffentlicht === false) {
                return g;
              }
            }
          }
          return { status: "rueckfall", rueckfall: { code: "KI_PRUEFER" } };
        }
        const roh = r && typeof r.grund === "string" ? r.grund : r && typeof r.code === "string" ? r.code : "";
        const code = roh === "GATE_GESCHLOSSEN" ? "KI_AUS"
          : roh === "FUNKTION_NICHT_IM_BE02_KATALOG" ? "KI_FUNKTION"
            : FEHLER_CODES.has(roh) ? roh : "KI_ANBIETER";
        return { status: "rueckfall", rueckfall: { code } };
      } catch (e) {
        const roh = e && typeof e.code === "string" ? e.code : "";
        return { status: "rueckfall", rueckfall: { code: FEHLER_CODES.has(roh) ? roh : "KI_ANBIETER" } };
      }
    },
  });
}

/**
 * @param {{
 *   gateway?: { ausfuehren: (sitzung: any, anfrage: any) => Promise<any> },   // fehlt = Anbieter aus: jeder Eintrag "nicht_verfuegbar"
 *   dispatcher?: { status: () => any, ausfuehren: Function },
 *   dispatcherDeps?: any,
 *   limits?: { konfig: () => any, stand: (betrieb: string) => any, gesamtStand: () => any },  // fehlt = kein Kontingentwissen: nichts läuft
 *   schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   funktionenFreigegeben?: Iterable<string>,
 *   kostenMaxJeStufe?: (stufe: number) => number,
 *   sitzungGueltig?: (sitzung: any) => boolean | Promise<boolean>,   // aktuelle Rolle/Sitzung je Eintrag neu prüfen (F4); false/Wurf = Stopp
 *   jetzt?: () => number,
 *   zufallId?: () => string,
 * }} o
 */
export function erzeugeBatchLauf(o = {}) {
  const aktiverDispatcher = !o.gateway && o.dispatcher
    ? o.dispatcher
    : !o.gateway && o.dispatcherDeps
      ? erzeugeGeminiFunktionsDispatcher(o.dispatcherDeps)
      : null;
  const gateway = o.gateway && typeof o.gateway.ausfuehren === "function"
    ? o.gateway
    : aktiverDispatcher
      ? erzeugeBatchDispatcherAdapter(aktiverDispatcher)
      : null;
  const limits = o.limits || null;
  const schalter = o.schalter || SCHALTER_AUS;
  const freigegeben = new Set(o.funktionenFreigegeben || []);
  const jetzt = o.jetzt || (() => Date.now());
  const zufallId = o.zufallId || (() => `b${randomBytes(12).toString("base64url")}`);
  /** @type {Map<string, any>} idempotenz-Schlüssel (bereichsgebunden, gehasht) → Auftrag */
  const nachSchluessel = new Map();
  /** @type {Map<string, any>} auftragsId → Auftrag */
  const nachId = new Map();

  const betriebNorm = (s) => {
    const b = s.betrieb;
    if (typeof b === "number" && Number.isInteger(b) && b >= 0) return String(b);
    if (typeof b === "string") {
      const t = b.trim();
      if (/^\d{1,6}$/.test(t)) return String(Number(t));
    }
    throw new KiFehler("KI_EINGABE", "Betrieb ungültig.");
  };
  const betriebKey = (s) => `${s.bestand}|${betriebNorm(s)}`;
  const bereich = (s) => hash([s.bestand, betriebNorm(s), s.person, s.rolle]);
  const mandant = (s) => hash([s.bestand, betriebNorm(s)]);
  const person = (s) => hash([s.bestand, betriebNorm(s), s.person]);

  /** Stufe 2: Mindestkosten je Eintrag in Mikroeuro = kostenMaxJeStufe(1) (Pflicht wie im Gateway); unbrauchbar → null. */
  const kostenJeEintrag = () => {
    if (typeof o.kostenMaxJeStufe !== "function") return null;
    let v;
    try { v = o.kostenMaxJeStufe(1); } catch { return null; }
    return Number.isInteger(v) && v >= 0 ? v : null;
  };
  /** Verbleibende Credits nach Monatskontingent, Tagesanteil je Betrieb, €-Restbudget und Plattform-Tagesbudget
      (streng, keine Überschreitung; fehlt ein Wert → 0). */
  function restCredits(s) {
    try {
      const k = limits.konfig();
      const st = limits.stand(betriebKey(s));
      const g = limits.gesamtStand();
      const kosten = kostenJeEintrag();
      const budget = st.budget && st.budget.restMikroEuro;
      if (kosten === null || !Number.isFinite(budget)) return 0;
      const nachBudget = kosten === 0 ? Infinity : Math.floor(budget / kosten) * MIN_CREDITS_JE_EINTRAG;
      const nachTagesDach = kosten === 0 || k.hartTagesKostenMikroEuro === null || k.hartTagesKostenMikroEuro === undefined
        ? Infinity
        : (Number.isFinite(k.hartTagesKostenMikroEuro) && k.hartTagesKostenMikroEuro >= 0
          && Number.isFinite(g.kostenTagMikroEuro) && g.kostenTagMikroEuro >= 0
          ? Math.max(0, Math.floor((k.hartTagesKostenMikroEuro - g.kostenTagMikroEuro) / kosten)) * MIN_CREDITS_JE_EINTRAG
          : 0);
      let nachMonatsDach = Infinity;
      if (kosten !== 0 && k.hartMonatsKostenMikroEuro !== null && k.hartMonatsKostenMikroEuro !== undefined) {
        if (typeof limits.gesamtMonatsStand === "function" && Number.isFinite(k.hartMonatsKostenMikroEuro) && k.hartMonatsKostenMikroEuro >= 0) {
          const gm = limits.gesamtMonatsStand();
          nachMonatsDach = gm && Number.isFinite(gm.kostenMonatMikroEuro) && gm.kostenMonatMikroEuro >= 0
            ? Math.max(0, Math.floor((k.hartMonatsKostenMikroEuro - gm.kostenMonatMikroEuro) / kosten)) * MIN_CREDITS_JE_EINTRAG
            : 0;
        } else {
          nachMonatsDach = 0;
        }
      }
      const werte = [st.credits.rest, st.tagesRest, k.tagesCredits - g.creditsTag];   // Stufe 2: auch der Tagesanteil je Betrieb
      return werte.every(Number.isFinite) ? Math.min(...werte, nachBudget, nachTagesDach, nachMonatsDach) : 0;
    } catch { return 0; }     // fail closed
  }
  const verbrauchtMonat = (s) => { try { const v = limits.stand(betriebKey(s)).credits.verbraucht; return Number.isFinite(v) ? v : null; } catch { return null; } };

  /** Abgelaufene Ergebnisse entfernen (TTL); laufende nie. */
  function ablaufen() {
    const t = jetzt();
    for (const x of [...nachId.values()]) if (x.status !== "laeuft" && Number.isFinite(t) && t - x.ende > BATCH_GRENZEN.ttlMs) { nachId.delete(x.id); nachSchluessel.delete(x.key); }
  }
  /** Platz schaffen NUR aus den eigenen Aufträgen des Verursachers (Person, dann Betrieb); nie fremde. Sonst Ablehnung. */
  function platzSchaffen(s) {
    const mine = (feld, wert, grenze) => {
      for (;;) {
        const liste = [...nachId.values()].filter((x) => x[feld] === wert);
        if (liste.length < grenze) return;
        const alt = liste.filter((x) => x.status !== "laeuft").sort((x, y) => x.ende - y.ende)[0];
        if (!alt) throw new GatewayFehler("KI_LIMIT", "Zu viele Batch-Aufträge.");
        nachId.delete(alt.id); nachSchluessel.delete(alt.key);
      }
    };
    mine("personKey", person(s), BATCH_GRENZEN.jePerson);
    mine("mandantKey", mandant(s), BATCH_GRENZEN.jeBetrieb);
    if (nachId.size >= BATCH_GRENZEN.auftraege) throw new GatewayFehler("KI_LIMIT", "Zu viele Batch-Aufträge.");
  }

  const zaehler = (a) => {
    const z = { gesamt: a.eintraege.length, fertig: 0, nicht_verfuegbar: 0, fehler: 0, nicht_ausgefuehrt: 0, laufend: a.laufend };
    for (const r of a.ergebnisse) if (r) z[r.status] += 1;
    return z;
  };
  const ansicht = (a) => Object.freeze({ id: a.id, status: a.status, grund: a.grund, fortschritt: Object.freeze(zaehler(a)), idempotenzSchluessel: a.schluessel });

  async function ablauf(a, s, abbruch) {
    const t0 = a.start;
    const deadline = t0 + a.spec.fristMs;
    let naechster = 0;
    let stopp = null;       // { status, grund }
    const stoppen = (status, grund) => { if (!stopp) stopp = { status, grund }; };
    const einer = async () => {
      for (;;) {
        if (stopp) return;
        if (abbruch.abgebrochen) { stoppen("abgebrochen", "abgebrochen"); return; }
        if (jetzt() >= deadline) { stoppen("frist_abgelaufen", "frist"); return; }
        if (!gatewayAn(schalter)) { stoppen("ausgeschaltet", "KI_AUS"); return; }
        if (typeof o.sitzungGueltig === "function") {
          let ok = false;
          try { ok = (await o.sitzungGueltig(s)) === true; } catch { ok = false; }
          if (!ok) { stoppen("nicht_mehr_berechtigt", "KI_ROLLE"); return; }
          if (stopp || abbruch.abgebrochen) continue;
        }
        const i = naechster;
        if (i >= a.eintraege.length) return;
        /* Kontingent vor JEDEM Eintrag (laufende Einträge sind schon gebucht, aber noch nicht abgerechnet: Reserve). */
        if (restCredits(s) - a.laufend * MIN_CREDITS_JE_EINTRAG < MIN_CREDITS_JE_EINTRAG) { stoppen("kontingent_erreicht", "KI_KONTINGENT"); return; }
        if (a.spec.maxCredits !== null) {
          const v = verbrauchtMonat(s);
          if (v === null || v - a.vorher + (a.laufend + 1) * MIN_CREDITS_JE_EINTRAG > a.spec.maxCredits) { stoppen("kontingent_erreicht", "auftragsbudget"); return; }
        }
        naechster += 1;
        a.laufend += 1;
        try {
          a.ergebnisse[i] = await eintragAusfuehren(a.eintraege[i], i, s);
        } finally { a.laufend -= 1; }
        const e = a.ergebnisse[i];
        if ((e.status === "fehler" || e.status === "nicht_verfuegbar") && ENDE_GRUND_CODES.has(e.code)) {
          if (e.code === "KI_KONTINGENT") stoppen("kontingent_erreicht", e.code);
          else if (e.code === "KI_LIMIT") stoppen("limit_erreicht", e.code);
          else stoppen("ausgeschaltet", e.code);
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: a.spec.parallel }, () => einer()));
    } catch { stoppen("abgebrochen", "KI_INTERN"); }
    for (let i = 0; i < a.eintraege.length; i++) {
      if (!a.ergebnisse[i]) a.ergebnisse[i] = { index: i, funktion: a.eintraege[i].funktion, status: "nicht_ausgefuehrt", code: stopp ? stopp.grund : "abgebrochen" };
    }
    a.status = stopp ? stopp.status : "fertig";
    a.grund = stopp ? stopp.grund : null;
    a.ende = jetzt();
  }

  async function eintragAusfuehren(anfrage, index, s) {
    const basis = { index, funktion: anfrage.funktion };
    if (!gateway) return { ...basis, status: "nicht_verfuegbar", code: "KI_NICHT_FREIGEGEBEN" };
    try {
      const antwort = await gateway.ausfuehren(s, anfrage);
      if (antwort && antwort.status === "fertig") return { ...basis, status: "fertig", antwort: antwort.ergebnis, kennzeichnung: antwort.kennzeichnung };
      const code = antwort && antwort.rueckfall && FEHLER_CODES.has(antwort.rueckfall.code) ? antwort.rueckfall.code : "KI_ANBIETER";
      return { ...basis, status: "nicht_verfuegbar", code };
    } catch (e) {
      /* Nur der Code, nie die Meldung oder Teile des Eintrags (kein Inhalt in Fehlern). */
      return { ...basis, status: "fehler", code: e && typeof e.code === "string" && FEHLER_CODES.has(e.code) ? e.code : "KI_INTERN" };
    }
  }

  function pruefenSitzung(s) {
    if (!istObj(s) || typeof s.rolle !== "string" || typeof s.person !== "string" || typeof s.bestand !== "string" || !s.person || !s.bestand)
      throw new KiFehler("KI_NICHT_ANGEMELDET", "Nicht angemeldet.");
  }

  /** @returns {Promise<ReturnType<typeof ansicht> & { neu: boolean }>} */
  async function starten(sitzung, rohSpec) {
    if (!gatewayAn(schalter)) throw new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet.");
    pruefenSitzung(sitzung);
    if (!BATCH_ROLLEN.includes(sitzung.rolle)) throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
    betriebNorm(sitzung);
    const spec = batchSpecLesen(rohSpec);
    for (const e of spec.eintraege) {
      const eintrag = funktionEintrag(e.funktion);
      if (!eintrag || eintrag.fremdtext) throw new KiFehler("KI_FUNKTION", "Diese Funktion gibt es nicht.");
      if (!rolleDarf(eintrag, sitzung.rolle)) throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
      if (!freigegeben.has(e.funktion)) throw new KiFehler("KI_FUNKTION", "Diese Funktion ist nicht freigeschaltet.");
    }
    const key = hash([bereich(sitzung), spec.schluessel]);
    const inhalt = hash([spec.eintraege, spec.maxCredits, spec.fristMs, spec.parallel]);
    ablaufen();
    const vorhanden = nachSchluessel.get(key);
    if (vorhanden) {
      if (vorhanden.inhalt !== inhalt) throw eingabeFehler();
      return { ...ansicht(vorhanden), neu: false };
    }
    /* Kontingent VOR dem Start: ohne Kontingentwissen oder bei zu wenig Rest läuft nichts. Ablehnungen werden NICHT gespeichert
       (kein Platz, kein Idempotenz-Schlüssel): ein späterer Versuch nach dem Zurücksetzen des Kontingents läuft neu. */
    const rest = limits ? restCredits(sitzung) : 0;
    const braucht = spec.eintraege.length * MIN_CREDITS_JE_EINTRAG;
    if (!limits || rest < braucht || (spec.maxCredits !== null && braucht > spec.maxCredits)) {
      const eintraegeAbgelehnt = spec.eintraege.map((e, i) => ({ index: i, funktion: e.funktion, status: "nicht_ausgefuehrt", code: "KI_KONTINGENT" }));
      return Object.freeze({ id: null, status: "kontingent_zu_knapp", grund: "KI_KONTINGENT", idempotenzSchluessel: spec.schluessel, neu: true,
        fortschritt: Object.freeze({ gesamt: spec.eintraege.length, fertig: 0, nicht_verfuegbar: 0, fehler: 0, nicht_ausgefuehrt: spec.eintraege.length, laufend: 0 }),
        eintraege: Object.freeze(eintraegeAbgelehnt.map((x) => Object.freeze(x))) });
    }
    ablaufen();
    platzSchaffen(sitzung);
    const a = { id: zufallId(), key, inhalt, schluessel: spec.schluessel, spec, eintraege: spec.eintraege, ergebnisse: new Array(spec.eintraege.length),
      status: "laeuft", grund: null, laufend: 0, start: jetzt(), ende: 0, vorher: 0, bereich: bereich(sitzung), mandantKey: mandant(sitzung), personKey: person(sitzung),
      abbruch: { abgebrochen: false }, fertigP: null };
    nachSchluessel.set(key, a); nachId.set(a.id, a);
    a.vorher = verbrauchtMonat(sitzung) ?? 0;
    const s2 = Object.freeze({ ...sitzung });
    a.fertigP = ablauf(a, s2, a.abbruch);
    return { ...ansicht(a), neu: true };
  }

  const finden = (sitzung, id) => {
    if (!gatewayAn(schalter)) throw new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet.");
    pruefenSitzung(sitzung);
    if (!BATCH_ROLLEN.includes(sitzung.rolle)) throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
    ablaufen();
    const a = typeof id === "string" ? nachId.get(id) : undefined;
    /* Fremde Aufträge gibt es nicht: gleiche Antwort wie „unbekannt“ (keine Auskunft über Existenz). */
    if (!a || a.bereich !== bereich(sitzung)) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
    return a;
  };

  return Object.freeze({
    starten,
    /** Fortschritt und Status (nur Zähler). */
    status(sitzung, id) { return ansicht(finden(sitzung, id)); },
    /** Wartet auf das Ende (für Tests und Aufrufer, die synchron weitermachen wollen). */
    async warten(sitzung, id) { const a = finden(sitzung, id); await a.fertigP; return ansicht(a); },
    /** Ergebnisse je Eintrag in Eingabereihenfolge, erst nach dem Ende. */
    ergebnis(sitzung, id) {
      const a = finden(sitzung, id);
      if (a.status === "laeuft") throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
      return Object.freeze({ ...ansicht(a), eintraege: Object.freeze(a.ergebnisse.map((r) => Object.freeze({ ...r }))) });
    },
    /** Bricht ab: kein weiterer Eintrag startet; bereits laufende Gateway-Aufrufe enden von selbst. */
    abbrechen(sitzung, id) { const a = finden(sitzung, id); a.abbruch.abgebrochen = true; return ansicht(a); },
    /** Gibt den Auftrag und seine Ergebnisse aus dem Speicher frei. */
    verwerfen(sitzung, id) { const a = finden(sitzung, id); if (a.status === "laeuft") a.abbruch.abgebrochen = true; nachId.delete(a.id); nachSchluessel.delete(a.key); return true; },
  });
}
