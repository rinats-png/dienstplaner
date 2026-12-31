/* ==========================================================================
   ÄNDERUNGSÜBERSICHT (WP-I24, F15) — Crystal 1.5 Ansicht für Planung, Leitung & Beschäftigte

   Zeigt die BERECHNETE Liste „Was hat sich im Plan geändert" (server/lib/intelligence/funktionen/aenderungsuebersicht.mjs).
   Es steht nichts von „KI" darauf: die Liste ist gerechnet; die Textzusammenfassung ist (noch) nicht verfügbar
   und sagt das.

   A1  Nur Leitung und Planung bekommen etwas gerendert; jede andere Rolle null (kein Platzhalter).
   A2  Texte nur als Text (React-Escaping), keine Links, kein Roh-HTML.
   A3  Barrierefrei: Liste als ul/li, Status per role=status, keine reine Farbkodierung; schmale Bildschirme:
       umbrechender Text (overflow-wrap), keine feste Breite, Bedienelemente mindestens 36 px hoch.
   A4  Kein console.*, kein Netz.
   A5  Eingehängt in Prioritäten über AenderungenKarte (unten): sie fragt zuerst den Server, ob es das hier gibt; ohne
       „ja“ wird nichts gezeigt. Der Aufruf geht nur über speicher.js (kein eigenes Netz in dieser Datei).
   ========================================================================== */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Btn } from "../../ui/bausteine.jsx";
import { heute } from "../../lib/datum.js";
import { addDays } from "../../regelwerk.js";
import { aenderungenStatus, aenderungenLaden, aenderungenGesehen, zugangsdaten } from "../../speicher.js";
import { FEHLER_GRUENDE_TEXTE, istZeitfehler, strukturiertenFehlerText } from "./fehler-meldungen.js";
import "../../crystal15/aenderungen.css";

export const AENDERUNG_TEXTE = Object.freeze({
  titel: "Änderungen im Plan",
  leer: "Im gewählten Zeitraum hat sich nichts geändert.",
  keinVergleich: "Es gibt noch keinen früheren Planstand zum Vergleichen.",
  neu: "neu eingeplant", geaendert: "geändert", entfernt: "nicht mehr eingeplant",
  frei: "frei", entwurf: "Entwurf, noch nicht veröffentlicht",
  gekuerzt: "Die Liste ist gekürzt, weil sie sehr lang ist.",
  seit: "Verglichen mit dem Stand, den du zuletzt als gesehen markiert hast",
  teil: "Verglichen wurde nur der Zeitraum",
  laedt: "Wird geladen …",
  fehler: "Die Änderungen konnten nicht angezeigt werden.",
});
export const AENDERUNG_FILTER_TEXTE = Object.freeze({
  alle: "Alle",
  artGruppe: "Filter nach Änderungsart",
  entwurfGruppe: "Filter nach Freigabestand",
  veroeffentlicht: "Veröffentlicht",
  entwuerfe: "Entwürfe",
  sucheLabel: "Nach Name, Datum oder Dienst filtern",
  suchePlatzhalter: "Name, Datum oder Dienst …",
  zuruecksetzen: "Filter zurücksetzen",
  keineTreffer: "Keine Einträge passen zum gewählten Filter.",
});
export const AENDERUNG_ROLLEN = Object.freeze(["leitung", "planer"]);
/** Nur diese Rollen bekommen eine Karte (Planung: Leitung und Planung, eigene Änderungen: Beschäftigte). Für jede andere Rolle antwortet der Server auf
 *  die Statusabfrage mit 403; sie wird dann gar nicht erst gestellt (Rundlauf mit 200 Personen: 403 beim Öffnen von „Start“ bei Schichtverantwortung und Betriebsrat). */
export const aenderungenAbfragen = (rolle) => AENDERUNG_ROLLEN.includes(rolle) || rolle === "mitarbeiter";
export const istDemoAenderungen = () => {
  try { return typeof zugangsdaten === "function" && zugangsdaten()?.demo === true; } catch { return false; }
};
const RAHMEN = { border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, maxWidth: "100%", overflowWrap: "anywhere" };
const ARTEN = ["neu", "geaendert", "entfernt"];
const datumDe = (d) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : "");
const dienst = (x) => (x && typeof x.kurz === "string" ? x.kurz : AENDERUNG_TEXTE.frei);
const zeit = (z) => (z && z.beginn && z.ende ? `${z.beginn}–${z.ende}${z.zweiter ? ` · ${z.zweiter.beginn}–${z.zweiter.ende}` : ""}` : "");

/** CSS-Klasse der Änderungsart (nur ergänzend zum Wort — nie reine Farbkodierung). */
export function diffArtKlasse(art) {
  if (art === "neu") return "c15a-pille c15a-pille--neu";
  if (art === "geaendert") return "c15a-pille c15a-pille--geaendert";
  if (art === "entfernt") return "c15a-pille c15a-pille--entfernt";
  return "c15a-pille";
}

/** Zähler je Änderungsart: bevorzugt gültige Server-Zahlen, leitet fehlende sicher aus den Ereignissen ab. */
export function zaehlerBerechnen(ereignisse, zaehler) {
  const aus = { neu: 0, geaendert: 0, entfernt: 0 };
  const liste = Array.isArray(ereignisse) ? ereignisse : [];
  for (const a of ARTEN) {
    const serverZahl = zaehler && typeof zaehler === "object" ? zaehler[a] : undefined;
    if (typeof serverZahl === "number" && Number.isInteger(serverZahl) && serverZahl >= 0) aus[a] = serverZahl;
    else aus[a] = liste.filter((e) => e && e.art === a).length;
  }
  return aus;
}

/** Reiner Filter für die Änderungsliste (Art, Freigabestand, Textsuche). Sucht Namen nur, wenn `mitName` wahr ist. */
export function aenderungenFiltern(ereignisse, { art = "alle", entwurf = "alle", suche = "", mitName = true } = {}) {
  const liste = Array.isArray(ereignisse) ? ereignisse : [];
  const begriff = typeof suche === "string" ? suche.trim().toLowerCase() : "";
  return liste.filter((e) => {
    if (!e || typeof e !== "object") return false;
    if (art !== "alle" && e.art !== art) return false;
    if (entwurf === "entwurf" && e.entwurf !== true) return false;
    if (entwurf === "veroeffentlicht" && e.entwurf === true) return false;
    if (!begriff) return true;
    const teile = [
      datumDe(e.datum),
      typeof e.datum === "string" ? e.datum : "",
      dienst(e.von),
      dienst(e.nach),
      mitName && typeof e.name === "string" ? e.name : "",
    ];
    return teile.some((t) => t && t.toLowerCase().includes(begriff));
  });
}

/** Womit verglichen wurde: Stand des letzten „Gesehen“ und, wenn der Stand nur einen Teil des Zeitraums deckt, dieser Teil. */
function Vergleichshinweis({ u }) {
  if (!u || typeof u !== "object" || u.status !== "ok") return null;
  const seit = datumDe(u.seit);
  const z = u.vergleichZeitraum;
  const teil = z && datumDe(z.von) && datumDe(z.bis) ? `${datumDe(z.von)} bis ${datumDe(z.bis)}` : "";
  const ohne = typeof u.ohneVergleich === "number" && Number.isInteger(u.ohneVergleich) && u.ohneVergleich > 0 ? u.ohneVergleich : 0;
  if (!seit && !teil && !ohne) return null;
  return (
    <p role="status" className="c15a-meta">
      {seit ? `${AENDERUNG_TEXTE.seit} (${seit}). ` : ""}
      {teil ? `${AENDERUNG_TEXTE.teil} ${teil}. ` : ""}
      {ohne ? `${ohne} ${ohne === 1 ? "Person steht" : "Personen stehen"} nur in einem der beiden Stände und ${ohne === 1 ? "wurde" : "wurden"} nicht verglichen.` : ""}
    </p>
  );
}

/** @param {{ rolle: string, uebersicht?: any, initialFilter?: { art?: string, entwurf?: string, suche?: string }, fuss?: any, laedt?: boolean }} props */
export function Aenderungsuebersicht({ rolle, uebersicht, initialFilter, fuss = null, laedt = false }) {
  const [artFilter, setArtFilter] = useState(initialFilter && ARTEN.includes(initialFilter.art) ? initialFilter.art : "alle");
  const [entwurfFilter, setEntwurfFilter] = useState(
    initialFilter && (initialFilter.entwurf === "entwurf" || initialFilter.entwurf === "veroeffentlicht") ? initialFilter.entwurf : "alle",
  );
  const [suche, setSuche] = useState(initialFilter && typeof initialFilter.suche === "string" ? initialFilter.suche : "");
  const gueltig = !!uebersicht && typeof uebersicht === "object" && Array.isArray(uebersicht.ereignisse) && (uebersicht.status === "ok" || uebersicht.status === "kein_vergleich");
  const ereignisse = useMemo(() => (gueltig ? uebersicht.ereignisse : []), [gueltig, uebersicht]);
  const zaehler = useMemo(() => zaehlerBerechnen(ereignisse, uebersicht && uebersicht.zaehler), [ereignisse, uebersicht]);
  const gefiltert = useMemo(
    () => aenderungenFiltern(ereignisse, { art: artFilter, entwurf: entwurfFilter, suche, mitName: true }),
    [ereignisse, artFilter, entwurfFilter, suche],
  );
  if (!AENDERUNG_ROLLEN.includes(rolle)) return null;
  const u = uebersicht;
  const hatEntwurf = ereignisse.some((e) => e && e.entwurf === true);
  const filterAktiv = artFilter !== "alle" || entwurfFilter !== "alle" || suche.trim() !== "";
  const resetFilter = () => { setArtFilter("alle"); setEntwurfFilter("alle"); setSuche(""); };
  const rumpf = (() => {
    const fehlerHinweis = u && typeof u === "object" && typeof u.fehlerText === "string" && u.fehlerText.trim()
      ? u.fehlerText.trim()
      : AENDERUNG_TEXTE.fehler;
    if (laedt) return <p role="status" className="c15a-status">{AENDERUNG_TEXTE.laedt}</p>;
    if (!gueltig) return <p role="status" className="c15a-status">{fehlerHinweis}</p>;
    if (u.status === "kein_vergleich") return <p role="status" className="c15a-status">{AENDERUNG_TEXTE.keinVergleich}</p>;
    if (!ereignisse.length) return <p role="status" className="c15a-status">{AENDERUNG_TEXTE.leer}</p>;
    return (
      <>
        <p role="status" className="c15a-status">
          {ARTEN.map((a) => `${zaehler[a]} ${AENDERUNG_TEXTE[a]}`).join(" · ")}
          {filterAktiv ? ` (${gefiltert.length} von ${ereignisse.length} angezeigt)` : ""}
        </p>
        <div className="c15a-filterleiste">
          <div className="c15a-filtergruppe" role="group" aria-label={AENDERUNG_FILTER_TEXTE.artGruppe}>
            <Btn size="sm" className="c15a-filter-pille" aria-pressed={artFilter === "alle"} onClick={() => setArtFilter("alle")}>
              {AENDERUNG_FILTER_TEXTE.alle} ({ereignisse.length})
            </Btn>
            {ARTEN.map((a) => (
              <Btn key={a} size="sm" className="c15a-filter-pille" aria-pressed={artFilter === a} onClick={() => setArtFilter(a)}>
                {AENDERUNG_TEXTE[a]} ({zaehler[a]})
              </Btn>
            ))}
          </div>
          {hatEntwurf && (
            <div className="c15a-filtergruppe" role="group" aria-label={AENDERUNG_FILTER_TEXTE.entwurfGruppe}>
              {[
                ["alle", AENDERUNG_FILTER_TEXTE.alle],
                ["veroeffentlicht", AENDERUNG_FILTER_TEXTE.veroeffentlicht],
                ["entwurf", AENDERUNG_FILTER_TEXTE.entwuerfe],
              ].map(([wert, label]) => (
                <Btn key={wert} size="sm" className="c15a-filter-pille" aria-pressed={entwurfFilter === wert} onClick={() => setEntwurfFilter(wert)}>
                  {label}
                </Btn>
              ))}
            </div>
          )}
          <input
            type="search"
            className="c15a-suche"
            value={suche}
            aria-label={AENDERUNG_FILTER_TEXTE.sucheLabel}
            placeholder={AENDERUNG_FILTER_TEXTE.suchePlatzhalter}
            onChange={(ev) => setSuche(ev.target.value)}
          />
          {filterAktiv && (
            <div className="c15a-filtergruppe">
              <Btn size="sm" kind="quiet" className="c15a-filter-pille" onClick={resetFilter}>
                {AENDERUNG_FILTER_TEXTE.zuruecksetzen}
              </Btn>
            </div>
          )}
        </div>
        {!gefiltert.length ? (
          <p role="status" className="c15a-status">{AENDERUNG_FILTER_TEXTE.keineTreffer}</p>
        ) : (
          <ul className="c15a-liste">
            {gefiltert.map((e, i) => {
              const vonZeit = e.zeiten && typeof e.zeiten === "object" ? zeit(e.zeiten.vorher) : "";
              const nachZeit = e.zeiten && typeof e.zeiten === "object" ? zeit(e.zeiten.nachher) : "";
              const artText = ARTEN.includes(e.art) ? AENDERUNG_TEXTE[e.art] : "";
              return (
              <li key={`${e.personId}|${e.datum}|${i}`} className="c15a-zeile">
                <div className="c15a-zeile-kopf">
                  <strong>{datumDe(e.datum)}</strong>
                  {typeof e.name === "string" && e.name ? <span>{e.name}</span> : null}
                  <span className={diffArtKlasse(e.art)}>{artText}</span>
                  {e.entwurf ? <span className="c15a-pille c15a-pille--entwurf">{AENDERUNG_TEXTE.entwurf}</span> : null}
                </div>
                <div className="c15a-diff">
                  {dienst(e.von)}{" → "}{dienst(e.nach)}
                  {vonZeit && nachZeit ? `, ${vonZeit} → ${nachZeit}` : ""}
                </div>
              </li>
              );
            })}
          </ul>
        )}
        {u.gekuerzt ? <p role="status" className="c15a-meta">{AENDERUNG_TEXTE.gekuerzt}</p> : null}
      </>
    );
  })();
  return (
    <section aria-label={AENDERUNG_TEXTE.titel} className="c15f-karte c15a-karte" style={RAHMEN}>
      <div className="c15a-kopf">
        <h3 className="c15a-titel">{AENDERUNG_TEXTE.titel}</h3>
      </div>
      {rumpf}
      <Vergleichshinweis u={u} />
      {u && u.zusammenfassung && u.zusammenfassung.verfuegbar === false && typeof u.zusammenfassung.text === "string"
        ? <p className="c15a-meta">{u.zusammenfassung.text}</p> : null}
      {u && u.zusammenfassung && u.zusammenfassung.verfuegbar === true && typeof u.zusammenfassung.text === "string" && u.zusammenfassung.text.trim()
        && u.zusammenfassung.kennzeichnung && u.zusammenfassung.kennzeichnung.kiGestuetzt === true
        && u.zusammenfassung.kennzeichnung.entwurf === true
        && u.zusammenfassung.kennzeichnung.veroeffentlicht !== true
        ? <section className="c15a-meta" aria-label="Sprachvorschlag (Entwurf, nicht veröffentlicht)"><strong>Sprachvorschlag (Entwurf, nicht veröffentlicht):</strong> {u.zusammenfassung.text}</section> : null}
      {fuss}
    </section>
  );
}

/* --------------------------------------------------------------------------
   Sicht für Beschäftigte (WP-I24): nur die EIGENEN Änderungen, so wie der Server sie liefert (keine Namen, keine
   fremden Personen, keine Entwurfstage). Gezeigt wird nur für die Rolle „mitarbeiter“; der Server entscheidet ohnehin.
   -------------------------------------------------------------------------- */
export const MEINE_AENDERUNG_TEXTE = Object.freeze({
  titel: "Was sich an meinen Diensten geändert hat",
  leer: "Seit du den Plan zuletzt als gesehen markiert hast, hat sich an deinen Diensten nichts geändert.",
  keinVergleich: "Sobald du „Gesehen“ gewählt hast, zeigen wir dir hier, was sich danach ändert.",
  fehler: "Die Änderungen konnten nicht angezeigt werden.",
});

/** @param {{ rolle: string, uebersicht?: any, initialFilter?: { art?: string }, fuss?: any, laedt?: boolean }} props */
export function MeineAenderungen({ rolle, uebersicht, initialFilter, fuss = null, laedt = false }) {
  const [artFilter, setArtFilter] = useState(initialFilter && ARTEN.includes(initialFilter.art) ? initialFilter.art : "alle");
  const gueltig = !!uebersicht && typeof uebersicht === "object" && Array.isArray(uebersicht.ereignisse) && (uebersicht.status === "ok" || uebersicht.status === "kein_vergleich");
  const ereignisse = useMemo(() => (gueltig ? uebersicht.ereignisse : []), [gueltig, uebersicht]);
  const zaehler = useMemo(() => zaehlerBerechnen(ereignisse, uebersicht && uebersicht.zaehler), [ereignisse, uebersicht]);
  const gefiltert = useMemo(() => aenderungenFiltern(ereignisse, { art: artFilter, mitName: false }), [ereignisse, artFilter]);
  if (rolle !== "mitarbeiter") return null;
  const u = uebersicht;
  const artenVorhanden = ARTEN.filter((a) => zaehler[a] > 0);
  const rumpf = (() => {
    const fehlerHinweis = u && typeof u === "object" && typeof u.fehlerText === "string" && u.fehlerText.trim()
      ? u.fehlerText.trim()
      : MEINE_AENDERUNG_TEXTE.fehler;
    if (laedt) return <p role="status" className="c15a-status">{AENDERUNG_TEXTE.laedt}</p>;
    if (!gueltig) return <p role="status" className="c15a-status">{fehlerHinweis}</p>;
    if (u.status === "kein_vergleich") return <p role="status" className="c15a-status">{MEINE_AENDERUNG_TEXTE.keinVergleich}</p>;
    if (!ereignisse.length) return <p role="status" className="c15a-status">{MEINE_AENDERUNG_TEXTE.leer}</p>;
    return (
      <>
        {artenVorhanden.length > 1 && (
          <div className="c15a-filterleiste">
            <div className="c15a-filtergruppe" role="group" aria-label={AENDERUNG_FILTER_TEXTE.artGruppe}>
              <Btn size="sm" className="c15a-filter-pille" aria-pressed={artFilter === "alle"} onClick={() => setArtFilter("alle")}>
                {AENDERUNG_FILTER_TEXTE.alle} ({ereignisse.length})
              </Btn>
              {artenVorhanden.map((a) => (
                <Btn key={a} size="sm" className="c15a-filter-pille" aria-pressed={artFilter === a} onClick={() => setArtFilter(a)}>
                  {AENDERUNG_TEXTE[a]} ({zaehler[a]})
                </Btn>
              ))}
            </div>
          </div>
        )}
        {!gefiltert.length ? (
          <p role="status" className="c15a-status">{AENDERUNG_FILTER_TEXTE.keineTreffer}</p>
        ) : (
          <ul className="c15a-liste">
            {gefiltert.map((e, i) => {
              const vonZeit = e.zeiten && typeof e.zeiten === "object" ? zeit(e.zeiten.vorher) : "";
              const nachZeit = e.zeiten && typeof e.zeiten === "object" ? zeit(e.zeiten.nachher) : "";
              const artText = ARTEN.includes(e.art) ? AENDERUNG_TEXTE[e.art] : "";
              return (
              <li key={`${e.datum}|${i}`} className="c15a-zeile">
                <div className="c15a-zeile-kopf">
                  <strong>{datumDe(e.datum)}</strong>
                  <span className={diffArtKlasse(e.art)}>{artText}</span>
                </div>
                <div className="c15a-diff">
                  {dienst(e.von)}{" → "}{dienst(e.nach)}
                  {vonZeit && nachZeit ? `, ${vonZeit} → ${nachZeit}` : ""}
                </div>
              </li>
              );
            })}
          </ul>
        )}
      </>
    );
  })();
  return (
    <section aria-label={MEINE_AENDERUNG_TEXTE.titel} className="c15f-karte c15a-karte" style={RAHMEN}>
      <div className="c15a-kopf">
        <h3 className="c15a-titel">{MEINE_AENDERUNG_TEXTE.titel}</h3>
      </div>
      {rumpf}
      <Vergleichshinweis u={u} />
      {fuss}
    </section>
  );
}

/* --------------------------------------------------------------------------
   Karte „Änderungen seit zuletzt als gesehen markiert“ (Einhängepunkt Prioritäten). Beschäftigte sehen nur die eigenen Änderungen
   (der Server filtert), Planung und Leitung die Liste des Plans. Zeitraum: heute bis in vier Wochen. „Gesehen“ merkt den
   heutigen Stand auf dem Server. Nein, unklar oder Fehler des Status heißt: nichts zeigen, auch keinen Platzhalter.
   -------------------------------------------------------------------------- */
export const AENDERUNGEN_TAGE = 28;
export const AENDERUNGEN_KNOPF = "Gesehen";
export const GESEHEN_TEXTE = Object.freeze({
  ok: "Als gesehen markiert. Ab jetzt zeigen wir dir, was sich danach ändert.",
  geaendert: "Der Plan hat sich inzwischen geändert. Die Liste wurde neu geladen; bitte prüfe sie und wähle dann noch einmal „Gesehen“.",
  zuGross: "Der Stand ist zu groß, um ihn abzulegen.",
  zuViele: "Zu viele Anfragen in kurzer Zeit. Bitte kurz warten.",
  kontingent: FEHLER_GRUENDE_TEXTE.kontingent,
  verboten: FEHLER_GRUENDE_TEXTE.verboten,
  aus: FEHLER_GRUENDE_TEXTE.aus,
  voruebergehend: "Das Speichern ist vorübergehend nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.",
  fehler: "Das hat nicht geklappt. Versuch es noch einmal.",
});

/** „Gesehen“: legt nur den Stand ab, den die gezeigte Liste hatte (`u.stand`). Gibt den Text für den Statusbereich zurück; nach 200 und
    409 wird die Liste neu geladen. Jeder Fehler wird gesagt, keiner verschluckt. */
export async function gesehenAusfuehren(u, zeitraum, merken, lesen) {
  if (!u || typeof u.stand !== "string") return GESEHEN_TEXTE.fehler;
  let text = GESEHEN_TEXTE.fehler;
  try {
    const r = await merken(zeitraum, u.stand);
    const status = r && typeof r.status === "number" ? r.status : 0;
    const strukt = r ? strukturiertenFehlerText(r, status, GESEHEN_TEXTE) : null;
    if (status === 200) text = GESEHEN_TEXTE.ok;
    else if (status === 409) text = GESEHEN_TEXTE.geaendert;
    else if (status === 422) text = GESEHEN_TEXTE.zuGross;
    else if (strukt) text = strukt;
    else if (status === 503 || status === 504) text = GESEHEN_TEXTE.voruebergehend;
    if (status === 200 || status === 409) await lesen();
  } catch (err) {
    if (istZeitfehler(err)) text = GESEHEN_TEXTE.voruebergehend;
    /* sonst bleibt der Stand, wie er war */
  }
  return text;
}

const ladenFehlerText = (r, err = null) => {
  if (istZeitfehler(err)) return GESEHEN_TEXTE.voruebergehend;
  const status = r && typeof r.status === "number" ? r.status : 0;
  if (status === 401) return "Die Anmeldung ist abgelaufen. Bitte neu anmelden.";
  const strukt = r ? strukturiertenFehlerText(r, status, {
    kontingent: GESEHEN_TEXTE.kontingent,
    verboten: GESEHEN_TEXTE.verboten,
    aus: GESEHEN_TEXTE.aus,
    zuViele: GESEHEN_TEXTE.zuViele,
  }) : null;
  if (strukt) return strukt;
  if (status === 503 || status === 504) return GESEHEN_TEXTE.voruebergehend;
  return null;
};

export function AenderungenKarte({ rolle, status = aenderungenStatus, laden = aenderungenLaden, merken = aenderungenGesehen }) {
  const [art, setArt] = useState(null);
  const [u, setU] = useState(null);
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState("");
  const aktiv = useRef(true);
  const seqRef = useRef(0);
  const epochRef = useRef(0);
  const vorherRef = useRef({ rolle, status });
  const zeitraum = useCallback(() => { const von = heute(); return { von, bis: addDays(von, AENDERUNGEN_TAGE - 1) }; }, []);
  const lesen = useCallback(async () => {
    const seq = ++seqRef.current;
    try {
      const r = await laden(zeitraum());
      if (!aktiv.current || seq !== seqRef.current) return;
      if (r && r.status === 200 && r.daten) setU(r.daten);
      else {
        const fehlerText = ladenFehlerText(r);
        setU(fehlerText ? { fehler: true, fehlerText } : { fehler: true });
      }
    } catch (err) {
      if (!aktiv.current || seq !== seqRef.current) return;
      const fehlerText = ladenFehlerText(null, err);
      setU(fehlerText ? { fehler: true, fehlerText } : { fehler: true });
    }
  }, [laden, zeitraum]);
  useEffect(() => {
    aktiv.current = true;
    let abgebrochen = false;
    if (vorherRef.current.rolle !== rolle || vorherRef.current.status !== status) {
      vorherRef.current = { rolle, status };
      epochRef.current += 1;
      seqRef.current += 1;
      setArt(null); setU(null); setMeldung(""); setBusy(false);
    }
    if (!aenderungenAbfragen(rolle)) return () => { abgebrochen = true; aktiv.current = false; epochRef.current += 1; seqRef.current += 1; };
    if (istDemoAenderungen()) return () => { abgebrochen = true; aktiv.current = false; epochRef.current += 1; seqRef.current += 1; };
    status().then((s) => {
      if (aktiv.current && !abgebrochen && s && s.verfuegbar === true && (s.art === "planung" || s.art === "eigene")) { setArt(s.art); lesen(); }
    }).catch(() => {});
    return () => { abgebrochen = true; aktiv.current = false; epochRef.current += 1; seqRef.current += 1; };
  }, [status, lesen, rolle]);
  if (!art) return null;
  if (art === "planung" && !AENDERUNG_ROLLEN.includes(rolle)) return null;
  if (art === "eigene" && rolle !== "mitarbeiter") return null;
  const gesehen = async () => {
    const epoch = epochRef.current;
    setBusy(true); setMeldung("");
    const text = await gesehenAusfuehren(u, zeitraum(), merken, lesen);
    if (aktiv.current && epoch === epochRef.current) { setMeldung(text); setBusy(false); }
  };
  const kannGesehen = !busy && !!u && typeof u.stand === "string";
  const fuss = (
    <div className="c15a-fuss">
      <Btn kind="primary" onClick={gesehen} disabled={!kannGesehen}>{AENDERUNGEN_KNOPF}</Btn>
      <p role="status" aria-live="polite">{meldung}</p>
    </div>
  );
  return (
    <div className="abschnitt">
      {art === "planung" ? <Aenderungsuebersicht rolle={rolle} uebersicht={u} fuss={fuss} laedt={u === null} /> : <MeineAenderungen rolle={rolle} uebersicht={u} fuss={fuss} laedt={u === null} />}
    </div>
  );
}
