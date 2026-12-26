/* ==========================================================================
   PLANFREIGABE UND ENTWÜRFE (WP-23)

   Ein Monatsplan ist ein Entwurf, bis die Planung ihn freigibt
   (m.freigaben[JJJJ-MM]). Beschäftigte bekommen die Einteilungen eines
   Entwurfs nicht (server/lib/sicht.mjs). Diese Datei ist die EINE Stelle,
   die entscheidet,

   - ob der Betrieb die Freigabe benutzt (planFreigabeAktiv),
   - welcher Tag ein Entwurfstag ist (istEntwurfstag).

   Server (sicht.mjs) und Oberfläche (src/App.jsx) rechnen mit denselben
   Funktionen. Rein, einzige Abhängigkeit ist die ebenso reine Zeitbasis
   betriebszeit.mjs — damit die Oberfläche sie einbinden kann.

   Übergang für bestehende Betriebe: Ein Betrieb, der noch nie einen Monat
   freigegeben hat und die Pflicht nicht eingeschaltet hat, behält das alte
   Verhalten — Beschäftigte sehen den ganzen Plan. Sonst verschwände mit dem
   Ausrollen von heute auf morgen der Einsatz aller Beschäftigten (und die
   Oberfläche rechnete stattdessen die Schichtfolge). Neue Betriebe
   (Selbststart, Erstbefüllung, Testräume, Betrieb anlegen) starten mit
   `einstellungen.planFreigabePflicht: true`. Die Leitung bekommt in den
   Aufgaben den Hinweis „Planfreigabe aktivieren", solange der Filter aus ist.
   ========================================================================== */
import { betriebstag, wanduhr } from "./betriebszeit.mjs";

const MONAT_FORM = /^\d{4}-(0[1-9]|1[0-2])$/;
const TAG_FORM = /^(\d{4})-(0[1-9]|1[0-2])-(\d{2})$/;
const istObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const gueltigerKalendertag = (s) => {
  const m = typeof s === "string" ? TAG_FORM.exec(s) : null;
  if (!m) return false;
  const j = Number(m[1]), mo = Number(m[2]), t = Number(m[3]);
  return t >= 1 && t <= new Date(Date.UTC(j, mo, 0)).getUTCDate();
};

/** Heute (JJJJ-MM-TT) in Berlin — zentrale Zeitbasis betriebszeit.mjs (WP-ZEIT). */
export function laufenderTag(jetzt = new Date()) {
  return betriebstag(jetzt);
}

/**
 * Sekunden bis zum nächsten Tageswechsel in Berlin (Mitternacht), gerechnet als 86400 minus Wanduhr-Sekunden des
 * Tages (am Umstellungstag also nicht die wirkliche Dauer — unverändert). Die Sekunde der Berliner Wanduhr ist die
 * UTC-Sekunde: Der Versatz zu UTC ist seit 1893 eine ganze Zahl von Minuten.
 */
export function sekundenBisTageswechsel(jetzt = new Date()) {
  const [h, min] = wanduhr(jetzt).split(":").map(Number);
  return 86400 - (h * 3600 + min * 60 + new Date(jetzt).getUTCSeconds());
}

/** Kalendertag JJJJ-MM-TT um n Tage versetzt (reine Kalenderrechnung, ohne Zeitzone). */
export function tagVersetzt(tag, n) {
  const d = new Date(`${tag}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Die freigegebenen Monate eines Betriebs (m.freigaben, Schlüssel JJJJ-MM). */
export function freigegebeneMonate(m) {
  const f = m && istObj(m.freigaben) ? m.freigaben : {};
  return new Set(Object.keys(f).filter((k) => MONAT_FORM.test(k) && f[k]));
}

/** Hat die Leitung die Planfreigabe ausdrücklich zur Pflicht gemacht? */
export const planFreigabePflicht = (m) => !!(m && istObj(m.einstellungen) && m.einstellungen.planFreigabePflicht === true);

/**
 * Wirkt für diesen Betrieb der Entwurfsfilter? Wenn er die Freigabe benutzt
 * (mindestens ein freigegebener Monat) oder die Pflicht eingeschaltet ist.
 */
export const planFreigabeAktiv = (m) => planFreigabePflicht(m) || freigegebeneMonate(m).size > 0;

/**
 * Betriebsrat und Entwurf (WP-23, Option C): Bis zur Rechtsentscheidung „Betriebsratsrechte“ (H-32, Mitbestimmung nach
 * § 87 BetrVG vor der Veröffentlichung) sieht der Betriebsrat den Plan wie bisher ganz — aus. Ist die Konstante `true`,
 * gilt für den Betriebsrat dieselbe Regel wie für Beschäftigte (Sicht, Kalender-Feed, vom Server gerechneter Dienst,
 * Auswertung): ein Entwurfstag geht nicht hinaus. Reine Code-Konstante (Muster VORGABEN_BETRIEBSRAT_LESEN), keine
 * Umgebungsvariable, kein Kopf, kein Parameter einer Anfrage.
 */
export const BR_ENTWURF_VERBERGEN = false;

/**
 * Gilt für diese Rolle der Entwurfsfilter? Die EINE Entscheidung für Sicht, Kalender-Feed und den vom Server gerechneten
 * Dienst: Beschäftigte immer (wenn der Betrieb die Freigabe benutzt), der Betriebsrat mit BR_ENTWURF_VERBERGEN oder
 * betriebsbezogenem Opt-in (`einstellungen.brEntwurfVerbergen === true`, Betreiberentscheidung 2026-12-19, § 6.4 br-rechte=JA).
 * Planung, Leitung, Schichtverantwortung und die Altrolle „kunde“ planen selbst und sehen den Entwurf.
 * @param {any} m  der Betrieb
 * @param {string} rolle
 * @param {boolean} [brVerbergen]  nur für Prüfungen (Vorgabe BR_ENTWURF_VERBERGEN)
 */
export function entwurfVerbergenFuer(m, rolle, brVerbergen = BR_ENTWURF_VERBERGEN) {
  const brAktiv = brVerbergen === true || !!(m && istObj(m.einstellungen) && m.einstellungen.brEntwurfVerbergen === true);
  if (rolle !== "mitarbeiter" && !(rolle === "betriebsrat" && brAktiv)) return false;
  return planFreigabeAktiv(m);
}

/**
 * Ist dieser Tag ein Entwurfstag — liegt er nach heute und gehört zu einem
 * nicht freigegebenen Monat? Was heute oder früher liegt, ist in Kraft. Ein
 * ungültiger Tag gilt als Entwurf (fail-closed). Ohne aktive Freigabe ist
 * nichts ein Entwurf.
 * @param {any} m  der Betrieb
 * @param {string} tag  JJJJ-MM-TT
 * @param {string} [heute]  JJJJ-MM-TT, Vorgabe: heute in Berlin
 */
export function istEntwurfstag(m, tag, heute = laufenderTag()) {
  return entwurfstagPruefer(m, heute).istEntwurf(tag);
}

/**
 * Die Entscheidung von istEntwurfstag für EINEN Betrieb und EIN „heute“, vorab aufbereitet — für viele Tage desselben
 * Betriebs (die Sicht des Plans) wird die Freigabe nur einmal gelesen. `istEntwurf(tag)` ist die eine Regel (istEntwurfstag
 * ruft sie). `kennung()` nennt alles, wovon sie abhängt: ob die Freigabe wirkt, die freigegebenen Monate, heute. Gleiche
 * Kennung heißt gleiche Entscheidung für jeden Tag; kommt eine Eingabe hinzu, gehört sie in die Kennung.
 * @param {any} m  der Betrieb
 * @param {string} [heute]  JJJJ-MM-TT, Vorgabe: heute in Berlin
 * @returns {{ istEntwurf: (tag: any) => boolean, kennung: () => string }}
 */
export function entwurfstagPruefer(m, heute = laufenderTag()) {
  const aktiv = planFreigabeAktiv(m);
  const heuteGueltig = gueltigerKalendertag(heute);
  /** @type {Set<string> | null} */
  let monate = null;
  const freigegeben = () => { if (!monate) monate = freigegebeneMonate(m); return monate; };
  return {
    istEntwurf(tag) {
      if (!aktiv) return false;
      if (!heuteGueltig) return true;
      if (typeof tag !== "string" || !gueltigerKalendertag(tag)) return true;
      if (tag <= heute) return false;
      return !freigegeben().has(tag.slice(0, 7));
    },
    kennung: () => JSON.stringify([aktiv, aktiv ? [...freigegeben()].sort() : [], heuteGueltig ? heute : null]),
  };
}
