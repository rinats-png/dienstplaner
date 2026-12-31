/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { kuenftigerBeginn } from "../../server/lib/beschaeftigung.mjs";
import { ALLE_STANDORTE, einheitenAmStandort, personAmStandort, urlaubskonto, stundenkonto, nachtJahr, mehrereStandorte, kontoSichtbar, sollStunden, abwesenheitAm, abwArt, nachweisLage, preis } from "../lib/fachlogik.js";
import { Kennzahlen } from "../gestalt/ansichten.jsx";
import { KontobeginnHinweis } from "../komponenten/kontobeginn-hinweis.jsx";
import { useState, useEffect, useMemo, useCallback } from "react";
import { useListenFenster, ListenFensterLeiste, LISTEN_SCHWELLE } from "../lib/listenfenster.js";
import { heute, fKurz, MON as MONATE } from "../lib/datum.js";
import { darf, krankRolle } from "../lib/berechtigung.js";
/* W5: „Importieren“ nach derselben Regel wie /api/import (server/lib/import-recht.mjs), nicht nach der Betriebsmatrix. */
import { importErlaubt } from "../lib/import-recht.js";
import { rolle, ROLLEN, rollenName } from "../lib/rollen.js";
import { imDienst, einheitAm, eintrittFehlt } from "../../server/lib/fachpruefung.mjs";
import { H1, Btn, Card, Rubrik, klickbar, Filterleiste, Seg, Lab, Avatar, Sel, Pill, Fussleiste, Field, Inp, Leer } from "../ui/bausteine.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { zahl, eur, sgnIst, n1Ist, n1 } from "../lib/format.js";
import { Standortwahl, Standortleiste, Sheet } from "../ui/leisten.jsx";
import { useEntwurf } from "../ui/dialogfokus.js";
import { C } from "../farben.js";
import { lesbar, NUM } from "../ui/thema.js";
import { vergebbareRollen } from "../../server/lib/rollenvergabe.mjs";
import { stundenText } from "../istdaten.js";
import { Icon } from "../gestalt/icons.jsx";
import { DOW } from "../lib/datum.js";
import { urlaubsReferenz, anspruchNachArbeitstagen } from "../../server/lib/arbeitszeitverteilung.mjs";
import { UrlaubsfristenUebersicht } from "./urlaubsfristen.jsx";
import { TabletPersonalSplit } from "../tablet/TabletPersonalSplit.jsx";

/* Datenreview PR #130 (4): Vorgabe der Einzelanlage. Kein Eintritt „heute“ und keine Funktion „Fachkraft“
   als stille Vorbelegung (leer; das Datum wird beim Speichern zu null). Wochenstunden und Urlaub sind
   Betriebsvorgaben (Einstellung Sollwochenstunden, 30 Tage) — sichtbar im Formular und mit Hinweis. */
export const neuePersonFormular = (m) => ({ vorname: "", nachname: "", funktion: "", einheitId: (m && Array.isArray(m.einheiten) && m.einheiten[0] && m.einheiten[0].id) || "",
  wochenstunden: m.einstellungen.sollWochenstunden, urlaubsanspruch: urlaubsReferenz(m), eintritt: "", rolle: "mitarbeiter", personalnummer: "",
  /* Entscheidung 2026-12-12 Nr. 2: Arbeitstage (optional) bestimmen die Vorbelegung des Urlaubsanspruchs, nicht die Wochenstunden. */
  arbeitstage: [], anspruchGeaendert: false });

const rollenPostenSumme = (r) => ((r && r.rechnung && Array.isArray(r.rechnung.posten))
  ? r.rechnung.posten.filter((x) => x.art === "planer" || x.art === "betriebsleiter")
    .reduce((summe, x) => summe + (Number(x.betrag) || 0), 0)
  : 0);

/**
 * Unverbindliche monatliche Netto-Mehrkosten beim Hinzufügen einer weiteren Person mit `rollenId`
 * (rechnet über dieselbe Preisquelle `preis()` / `preisRechnen()` wie die Abrechnung).
 * `null` = Tarifauskunft derzeit nicht bestimmbar (z. B. Individual / auf Anfrage).
 */
export function rollenAufpreisVorschau(m, rollenId, ym, d0) {
  if (!rolle(rollenId).berechnet || rollenId === "mitarbeiter") return 0;
  try {
    const basis = preis(null, m, ym);
    if (!basis || !basis.rechnung || basis.kontaktEmpfohlen || basis.t?.aufAnfrage) return null;
    const eintritt = ym && d0 && ym < d0.slice(0, 7) ? `${ym}-01` : d0;
    const probe = {
      id: "__vorschau_rolle__",
      rolle: rollenId,
      status: "aktiv",
      eintritt,
      austritt: null,
      bereich: "ALLE",
      imSchichtdienst: rollenId === "subplaner",
    };
    const neu = preis(null, { ...m, personen: [...(m.personen || []), probe] }, ym);
    if (!neu || !neu.rechnung || neu.kontaktEmpfohlen || neu.t?.aufAnfrage) return null;
    return Math.round((rollenPostenSumme(neu) - rollenPostenSumme(basis)) * 100) / 100;
  } catch {
    return null;
  }
}

/* ================================ PERSONAL =============================== */
export function Personal({ sitz, ym, akt, oeffnePerson, standortId = ALLE_STANDORTE, setStandortId = () => {}, istTablet = false, initialNeu = false }) {
  const m = sitz.mandant;
  const [q, setQ] = useState(""), [such, setSuch] = useState(""), [filter, setFilter] = useState("alle"), [neu, setNeu] = useState(initialNeu);
  /* Fehlermeldung des Dialogs „Person hinzufügen“: nie stumm abweisen. */
  const [neuFehler, setNeuFehler] = useState(null);
  /* Referenz 22: Liste (Tabelle mit Zugangsart) oder Karten (je Person eine Karte, nur Anzeige und Öffnen). */
  /* WP-21 Teil 6: auf dem Telefon (bis 820 px) beginnt die Ansicht mit den Karten; die Tabelle mit Zugangsart und Konten braucht Breite (Umschalter bleibt). */
  const [ansicht, setAnsicht] = useState(() => (typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 820px)").matches ? "karten" : "liste"));
  useEffect(() => { const t = setTimeout(() => setSuch(q), 200); return () => clearTimeout(t); }, [q]);
  const jahr = Number(ym.slice(0, 4)), d0 = heute();
  const zeigt = darf(sitz, "account.view.all");
  const darfStaffEdit = darf(sitz, "staff.edit");
  const [f, setF, leeren] = useEntwurf(() => neuePersonFormular(m));

  /* Die Einheiten des gewählten Standorts. Sie tragen zweierlei: die
     Auswahlknöpfe darunter und die Frage, wer überhaupt in der Liste steht. */
  const einheiten = einheitenAmStandort(m, standortId);
  /* Ein Standortwechsel macht eine Einheitenauswahl von vorhin ungültig —
     sonst zeigte die Liste nichts an, ohne dass ersichtlich wäre, warum. */
  useEffect(() => {
    if (filter !== "alle" && filter !== "aus" && !einheiten.some((e) => e.id === filter))
      setFilter("alle");
  }, [standortId]);

  /* ANW-T03-2: Wer erst später eintritt, steht schon in der Liste (sonst wirkt er nicht angelegt und wird doppelt
     erfasst); Einheit und Standort gelten dann am Eintrittstag. */
  const kuenftig = useCallback((p) => !eintrittFehlt(p) && !!kuenftigerBeginn(p, d0) && !p.austritt && p.status !== "gesperrt", [d0]);
  const stichtag = useCallback((p) => (kuenftig(p) ? kuenftigerBeginn(p, d0) : d0), [kuenftig, d0]);
  const gelistet = useCallback((p) => imDienst(p, d0) || !!p.austritt || eintrittFehlt(p) || kuenftig(p), [d0, kuenftig]);
  const eintrittText = useCallback((p) => (kuenftig(p) ? `Eintritt am ${kuenftigerBeginn(p, d0).split("-").reverse().join(".")}` : ""), [kuenftig, d0]);

  /* O(1)-Nachschlage-Maps statt O(N·E) / O(N·Q) inside Render-Schleifen. */
  const einheitMap = useMemo(() => new Map((m.einheiten || []).map((x) => [x.id, x])), [m.einheiten]);
  const qualiMap = useMemo(() => new Map((m.qualifikationen || []).map((x) => [x.id, x])), [m.qualifikationen]);
  const meineVergebbaren = useMemo(
    () => (darfStaffEdit ? vergebbareRollen(krankRolle(sitz) === "kunde" ? "leitung" : krankRolle(sitz)) : []),
    [darfStaffEdit, sitz]
  );
  const neuRollen = useMemo(
    () => ROLLEN.filter((x) => !x.extern && meineVergebbaren.includes(x.id)),
    [meineVergebbaren]
  );
  const gewaehlteRolle = neuRollen.some((x) => x.id === f.rolle)
    ? f.rolle
    : (neuRollen[0] ? neuRollen[0].id : "");
  const oeffneNeu = () => {
    const patch = {};
    if (neuRollen.length && !neuRollen.some((x) => x.id === f.rolle)) {
      patch.rolle = neuRollen[0].id;
    }
    const gefilterteEinheit = filter !== "alle" && filter !== "aus" && einheiten.some((e) => e.id === filter) ? filter : "";
    const zielEinheit = gefilterteEinheit || (einheiten[0] && einheiten[0].id) || "";
    const entwurfLeer = !String(f.vorname || "").trim() && !String(f.nachname || "").trim();
    if (zielEinheit && (entwurfLeer || !einheiten.some((e) => e.id === f.einheitId))) {
      patch.einheitId = zielEinheit;
    }
    if (Object.keys(patch).length) setF({ ...f, ...patch });
    setNeuFehler(null);
    setNeu(true);
  };

  /* Bestandskennzahlen einmalig memoisieren (statt mehrfachem Filter auf 500–5000 MA je Render). */
  const anzahlImDienst = useMemo(() => m.personen.filter((p) => imDienst(p, d0)).length, [m.personen, d0]);
  const gelistetePersonen = useMemo(() => m.personen.filter(gelistet), [m.personen, gelistet]);
  const anzahlAktiveGelistet = useMemo(() => gelistetePersonen.filter((p) => !p.austritt).length, [gelistetePersonen]);

  /* Datenreview PR #130 (1): Ohne Eintritt ist eine Person an keinem Tag im Dienst — sie bleibt trotzdem in
     der Liste (sonst wäre sie unauffindbar und ihr Eintritt nicht nachzutragen).
     Performance 2027: Filtern zuerst, teure Kontenberechnung (urlaubskonto/stundenkonto/nachtJahr) nur für das sichtbare Fenster. */
  const gefiltert = useMemo(() => {
    const s = such.trim().toLowerCase();
    return gelistetePersonen
      .filter((p) => personAmStandort(m, p, standortId, stichtag(p)))
      .filter((p) => filter === "alle" ? true : filter === "aus" ? !!p.austritt : einheitAm(p, stichtag(p)) === filter)
      .filter((p) => (s ? `${p.vorname} ${p.nachname}`.toLowerCase().includes(s) : true));
  }, [m, gelistetePersonen, filter, such, standortId, stichtag]);
  const fenster = useListenFenster(gefiltert.length, LISTEN_SCHWELLE, `${standortId}|${filter}|${such}`);
  const zeilen = useMemo(() => gefiltert.slice(0, fenster.zeigen)
    .map((p) => ({ p, url: urlaubskonto(m, p, jahr), kto: stundenkonto(m, p, ym), nacht: nachtJahr(m, p, jahr) })),
  [m, gefiltert, fenster.zeigen, jahr, ym]);

  /* Kennzahlreihe (Referenz 22) — nur aus vorhandenen Daten, über die Personen im Bestand am gewählten Standort.
     Stunden nur, wo die Konten sichtbar sind (kontoSichtbar, wie in der Tabelle); sonst fehlen die Karten. */
  const kennzahlen = useMemo(() => {
    const bestand = m.personen.filter((p) => imDienst(p, d0) && personAmStandort(m, p, standortId, d0));
    const mitKonto = zeigt ? bestand.filter((p) => kontoSichtbar(sitz, p)) : [];
    let soll = 0, plusSumme = 0, plusAnzahl = 0;
    for (let i = 0; i < mitKonto.length; i += 1) {
      const p = mitKonto[i];
      soll += sollStunden(m, p, ym) || 0;
      const k = stundenkonto(m, p, ym);
      if (typeof k === "number" && k > 0) { plusSumme += k; plusAnzahl += 1; }
    }
    const abw = bestand.map((p) => abwesenheitAm(m, p.id, d0)).filter(Boolean);
    const arten = {};
    for (const a of abw) { const l = abwArt(a.art).label; arten[l] = (arten[l] || 0) + 1; }
    const ids = new Set(bestand.map((p) => p.id));
    const nl = nachweisLage(m);
    const bald = nl.bald.filter((x) => ids.has(x.person.id)).length;
    const ab = nl.abgelaufen.filter((x) => ids.has(x.person.id)).length;
    return { mitKonto: mitKonto.length, soll, plus: { length: plusAnzahl }, plusSumme, abw: abw.length, arten, bald, ab };
  }, [m, ym, standortId, zeigt, sitz, d0]);

  /* Tarifstand des Betriebs für ehrliche Rollen-Kostenhinweise (keine pauschale „ohne Zusatzkosten“-Behauptung über Kontingent). */
  const tarifLage = useMemo(() => {
    try {
      const p = preis(null, m, ym);
      if (!p || !p.rechnung || p.kontaktEmpfohlen || p.t?.aufAnfrage) return null;
      const zusatzBL = p.rechnung.posten.some((x) => x.art === "betriebsleiter" && (Number(x.menge) || 0) > 0);
      return { zusatzPlaner: p.zusatzPlaner || 0, zusatzBL };
    } catch {
      return null;
    }
  }, [m, ym]);
  const aufpreisWahl = useMemo(
    () => (gewaehlteRolle ? rollenAufpreisVorschau(m, gewaehlteRolle, ym, d0) : 0),
    [m, gewaehlteRolle, ym, d0],
  );
  const rolleHinweis = gewaehlteRolle
    ? (!rolle(gewaehlteRolle).berechnet || gewaehlteRolle === "mitarbeiter"
      ? `${rolle(gewaehlteRolle).text} — ohne Zusatzkosten.`
      : aufpreisWahl === null
        ? `${rolle(gewaehlteRolle).text} — Abrechnung gemäß Tarifvertrag.`
        : aufpreisWahl > 0
          ? `${rolle(gewaehlteRolle).text} — zusätzlich ${eur(aufpreisWahl)} netto je Monat über dem Tarifkontingent.`
          : `${rolle(gewaehlteRolle).text} — ohne Zusatzkosten im aktuellen Tarifkontingent.`)
    : "Keine vergebbare Zugangsart verfügbar.";
  const zeilenPreisText = (rollenId) => {
    if (!rolle(rollenId).berechnet) return "kostenfrei";
    if (rollenId === "mitarbeiter") return "im Tarif enthalten";
    if (!tarifLage) return "gemäß Tarif";
    if (rollenId === "leitung") return tarifLage.zusatzBL ? "gemäß Tarifkontingent" : "im Tarif enthalten";
    return tarifLage.zusatzPlaner > 0 ? "gemäß Tarifkontingent" : "im Tarif enthalten";
  };

  return (
    <div>
      {/* Hier stand „Jede vergebene Zugangsart wirkt unmittelbar auf die
          monatlichen Kosten des Betriebs." Das stimmte einmal und stimmt
          seit der Umstellung auf den Standortpreis nicht mehr — zwei
          Zeilen tiefer steht `preisWirkung = () => 0`. Eine Oberfläche,
          die Kosten androht, die es nicht gibt, kostet Vertrauen. */}
      <H1 sub={`${zahl(anzahlImDienst)} Personen im Bestand.`
        + (mehrereStandorte(m) && standortId !== ALLE_STANDORTE
          ? ` Angezeigt wird ${((m.standorte || []).find((s) => s.id === standortId) || {}).name}.` : "")}
        right={<div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Seg value={ansicht} onChange={setAnsicht} options={[{ id: "liste", label: "Liste" }, { id: "karten", label: "Karten" }]} />
          <Standortwahl m={m} wert={standortId} setWert={setStandortId} />
          {importErlaubt(sitz) && <Btn onClick={akt.oeffneImport}>Importieren</Btn>}
          {darf(sitz, "staff.edit") && <Btn kind="primary" onClick={oeffneNeu}>Person hinzufügen</Btn>}</div>}>Personal</H1>

      {/* Ohne gewählten Standort steht hier, woraus der Betrieb besteht —
          und ein Klick führt hinein. */}
      {standortId === ALLE_STANDORTE && (
        <Standortleiste m={m} wert={standortId} setWert={setStandortId} />)}

      <Kennzahlen min={190} style={{ marginBottom: 22 }} kacheln={[
        kennzahlen.mitKonto > 0 && { label: `Sollstunden ${MONATE[Number(ym.slice(5, 7)) - 1]}`, wert: zahl(Math.round(kennzahlen.soll)), einheit: "h",
          sub: `${kennzahlen.mitKonto} Personen mit Konto` },
        { label: "Nachweise laufen ab", ton: kennzahlen.bald || kennzahlen.ab ? "warn" : "ok", wert: kennzahlen.bald,
          sub: kennzahlen.ab ? `${kennzahlen.ab} abgelaufen` : "in den nächsten Wochen" },
        { label: "Abwesend heute", wert: kennzahlen.abw,
          sub: Object.entries(kennzahlen.arten).map(([l, n]) => `${n} ${l}`).join(" · ") || "alle verfügbar" },
        kennzahlen.mitKonto > 0 && { label: "Mehrarbeit", wert: `+${n1Ist(kennzahlen.plusSumme)}`, einheit: "h",
          sub: `auf ${kennzahlen.plus.length} Personen` },
      ]} />
      {kennzahlen.mitKonto > 0 && <KontobeginnHinweis sitz={sitz} akt={akt} ym={ym} />}
      <UrlaubsfristenUebersicht sitz={sitz} m={m} personen={gefiltert} akt={akt} oeffnePerson={oeffnePerson} />

      {darf(sitz, "staff.edit") && anzahlAktiveGelistet <= 1 && (
        <Card style={{ padding: 28, marginBottom: 22 }}>
          <Rubrik>Erster Schritt</Rubrik>
          <div style={{ fontSize: 22, fontWeight: 400, letterSpacing: "-.025em", margin: "8px 0 8px" }}>
            Der Betrieb hat noch <b style={{ fontWeight: 700 }}>kein Personal</b>.
          </div>
          <div style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.55, maxWidth: 620, marginBottom: 22 }}>
            Ohne Personal bleibt der Plan leer. Es gibt zwei Wege: eine vorhandene Liste aus
            Tabellenkalkulation oder Personalsystem einlesen, oder Personen einzeln anlegen.
            Beides lässt sich jederzeit ergänzen.
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 14 }}>
            {importErlaubt(sitz) && <div className="karte" {...klickbar(akt.oeffneImport)}
              style={{ padding: 20, cursor: "pointer" }}>
              <div style={{ fontSize: 16, fontWeight: 650, marginBottom: 6 }}>Liste einlesen</div>
              <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.5, marginBottom: 14 }}>
                Aus Excel, CSV oder einem Personalsystem. Format wird erkannt, Spalten werden zugeordnet.
              </div>
              <span className="btn btn-sm btn-primary">Importieren</span>
            </div>}
            <div className="karte" {...klickbar(oeffneNeu)}
              style={{ padding: 20, cursor: "pointer" }}>
              <div style={{ fontSize: 16, fontWeight: 650, marginBottom: 6 }}>Einzeln anlegen</div>
              <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.5, marginBottom: 14 }}>
                Name, Einheit, Wochenstunden. Zugangsart und Qualifikationen folgen danach.
              </div>
              <span className="btn btn-sm">Person hinzufügen</span>
            </div>
          </div>
          <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 18, lineHeight: 1.5 }}>
            Die Zugangsart wird in der Liste unten je Person vergeben — sie bestimmt, was jemand sehen
            und ändern darf.
          </div>
        </Card>)}

      {istTablet ? (
        <TabletPersonalSplit sitz={sitz} ym={ym} oeffnePerson={oeffnePerson} initialStandortId={standortId} />
      ) : (<>
      <Filterleiste suche={q} setSuche={setQ} platzhalter="Name suchen">
        <div className="seg-umbruch"><Seg value={filter} onChange={setFilter} options={[{ id: "alle", label: "Alle" },
          ...einheiten.map((e) => ({ id: e.id, label: e.name.replace(m.einheitLabel, "").trim() || e.name })),
          { id: "aus", label: "Ausgetreten" }]} /></div>
      </Filterleiste>

      {gefiltert.length === 0 ? (() => {
        const hatStandortFilter = standortId !== ALLE_STANDORTE;
        const hatSuchOderEinheit = !!such.trim() || filter !== "alle";
        const hatFilter = !!q.trim() || hatSuchOderEinheit || hatStandortFilter;
        return (
          <Card>
            <Leer titel="Keine Personen gefunden"
              text={hatSuchOderEinheit
                ? "Mit dieser Suche oder Auswahl wurde niemand gefunden."
                : hatStandortFilter
                  ? "An diesem Standort sind derzeit keine Personen zugeordnet."
                  : "Im Bestand sind derzeit keine Personen vorhanden."}
              aktion={hatFilter
                ? <Btn size="sm" onClick={() => { setQ(""); setSuch(""); setFilter("alle"); setStandortId(ALLE_STANDORTE); }}>Filter zurücksetzen</Btn>
                : undefined} />
          </Card>
        );
      })() : ansicht === "karten" ? (<>
        <div className="personenraster">
          {zeilen.map(({ p, url, kto }) => {
            const e = einheitMap.get(einheitAm(p, stichtag(p)));
            const konto = zeigt && kontoSichtbar(sitz, p);
            return (
              <div key={p.id} className="karte kachel-karte karte-hover" {...klickbar(() => oeffnePerson(p.id))} style={{ cursor: "pointer" }}>
                <div className="kachel-karte-kopf">
                  <Avatar person={p} style={{ opacity: p.austritt ? .45 : 1 }} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 15, fontWeight: 640 }}>{p.vorname} {p.nachname}</div>
                    <div style={{ fontSize: 12.5, color: C.dim }}>{p.funktion || rollenName(m, p.rolle)}{p.austritt ? ` · ${p.austritt < d0 ? "ausgetreten" : "Austritt"} ${fKurz(p.austritt)}` : ""}{eintrittFehlt(p) ? " · Eintritt fehlt" : ""}{kuenftig(p) ? ` · ${eintrittText(p)}` : ""}</div>
                  </div>
                  <Pill size="sm">{rollenName(m, p.rolle)}</Pill>
                </div>
                <div style={{ fontSize: 13, color: e ? lesbar(e.farbe) : C.dimmer }}>{e ? e.name : "—"}</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {(p.qualifikationen || []).map((qid) => { const qq = qualiMap.get(qid);
                    return qq ? <Pill key={qid} size="sm">{qq.kurz}</Pill> : null; })}</div>
                {konto && (
                  <div className="kachel-karte-werte">
                    <div><Lab>Resturlaub</Lab><div style={{ fontSize: 15, fontWeight: 600, ...NUM }}>{url.beiLeitung ? url.vermerk : url.anspruch === null || url.rest === null ? "–" : `${url.rest} / ${url.anspruch}`}</div></div>
                    <div><Lab>Stundenkonto</Lab><div style={{ fontSize: 15, fontWeight: 600, color: kto === null || Math.abs(kto) < 12 ? C.text : kto > 0 ? C.warn : C.accent, ...NUM }}>{sgnIst(kto)} h</div></div>
                  </div>)}
              </div>);
          })}
        </div>
        <ListenFensterLeiste fenster={fenster} gesamt={gefiltert.length} einheit="Personen" />
      </>) : (
      <Card>
        <Scrollbereich label="Personal, Tabelle mit Zugangsart, Qualifikationen und Konten">
        <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 980 }}>
          <thead><tr>{["Person", m.einheitLabel, "Zugangsart", "Qualifikationen", "Resturlaub", "Stundenkonto", `Nacht ${jahr}`, ""].map((h, i) => (
            <th key={i} scope="col" style={{ textAlign: i > 3 ? "right" : "left", padding: "14px 18px", borderBottom: `1px solid ${C.lineSoft}` }}><Lab>{h || <span className="nurLeser">Aktionen</span>}</Lab></th>))}</tr></thead>
          <tbody>{zeilen.map(({ p, url, kto, nacht }) => {
            const e = einheitMap.get(einheitAm(p, stichtag(p)));
            return (<tr key={p.id} className="row">
              {/* WP-40 (WCAG 2.5.3): kein eigener Name; die Zelle heißt, was sichtbar in ihr steht (Name, Funktion). */}
              <td {...klickbar(() => oeffnePerson(p.id))}
                style={{ padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}`, cursor: "pointer" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <Avatar person={p} style={{ opacity: p.austritt ? .45 : 1 }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 550, opacity: p.austritt ? .5 : 1 }}>
                      {p.nachname}, {p.vorname}</div>
                    <div style={{ fontSize: 12, color: C.dimmer }}>{p.funktion}{p.austritt ? ` · ${p.austritt < d0 ? "ausgetreten" : "Austritt"} ${fKurz(p.austritt)}` : ""}{eintrittFehlt(p) ? `${p.funktion ? " · " : ""}Eintritt fehlt` : ""}{kuenftig(p) ? `${p.funktion ? " · " : ""}${eintrittText(p)}` : ""}</div>
                  </div>
                </div></td>
              <td style={{ padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}`, fontSize: 13, color: e ? lesbar(e.farbe) : C.dimmer }}>{e ? e.name : "—"}</td>
              <td style={{ padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>
                {/* Angeboten wird nur, was diese Rolle auch vergeben darf —
                    und nur an Personen, deren jetzige Rolle im eigenen
                    Bereich liegt. Der Server prüft dasselbe noch einmal;
                    hier steht es, damit niemand eine Auswahl trifft, die
                    danach mit einer Fehlermeldung zurückkommt. */}
                {(() => {
                  const darfIch = meineVergebbaren.includes(p.rolle) || !meineVergebbaren.length ? meineVergebbaren : [];
                  return darfIch.length ? (
                    <Sel value={p.rolle} onChange={(ev) => akt.setzeRolle(p.id, ev.target.value)} style={{ width: 180 }}
                      aria-label={`Rolle von ${[p.vorname, p.nachname].filter(Boolean).join(" ")}`}>
                      {ROLLEN.filter((x) => darfIch.includes(x.id))
                        .map((x) => <option key={x.id} value={x.id}>{rollenName(m, x.id)}</option>)}</Sel>
                  ) : (<>
                    <Pill size="sm">{rollenName(m, p.rolle)}</Pill>
                    {meineVergebbaren.length > 0 && (
                      <div style={{ fontSize: 11, color: C.dimmer, marginTop: 4 }}>
                        Diese Rolle liegt nicht unterhalb deiner eigenen.</div>)}
                  </>);
                })()}
                <div style={{ fontSize: 11, color: C.dimmer, marginTop: 4, ...NUM }}>
                  {zeilenPreisText(p.rolle)}</div></td>
              <td style={{ padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {(p.qualifikationen || []).map((qid) => { const qq = qualiMap.get(qid);
                    return qq ? <Pill key={qid} size="sm">{qq.kurz}</Pill> : null; })}</div></td>
              {zeigt && kontoSichtbar(sitz, p) ? (<>
                <td style={{ padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right" }}>
                  <div style={{ fontSize: 14, color: !url.beiLeitung && url.rest !== null && url.rest < 5 ? C.warn : C.text, ...NUM }}>{url.beiLeitung || url.rest === null ? "–" : url.rest}</div>
                  <div style={{ fontSize: 11.5, color: C.dimmer, ...NUM }}>{url.beiLeitung ? url.vermerk : url.anspruch === null ? "nicht hinterlegt" : `von ${url.anspruch}`}</div></td>
                <td style={{ padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 14,
                  color: kto === null || Math.abs(kto) < 12 ? C.dim : kto > 0 ? C.warn : C.accent, ...NUM }}>{sgnIst(kto)} h</td>
                <td style={{ padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right" }}>
                  <div style={{ fontSize: 14, ...NUM }}>{n1Ist(nacht.stunden)} h</div>
                  <div style={{ fontSize: 11.5, color: C.dimmer, ...NUM }}>{stundenText(nacht.anzahl, String)} Dienste</div></td>
              </>) : <td colSpan={3} style={{ padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 12.5, color: C.dimmer }}>
                {zeigt ? "Konten dieser Person nicht im eigenen Bereich" : "Konten nur für die Planung sichtbar"}</td>}
              {/* ANW-T03-7: Der Pfeil öffnet wie die Namenszelle (Maus und Finger); Tastatur und Vorlesen nutzen die Namenszelle. */}
              <td aria-hidden="true" onClick={() => oeffnePerson(p.id)} style={{ padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", color: C.dimmer, cursor: "pointer" }}><Icon n="chevron-rechts" size={16} /></td>
            </tr>); })}</tbody>
        </table>
        </Scrollbereich>
        <ListenFensterLeiste fenster={fenster} gesamt={gefiltert.length} einheit="Personen" />
      </Card>)}
      </>)}

      {darfStaffEdit && (
        <Fussleiste>
          <span style={{ fontSize: 13.5, color: C.dim, flex: 1, minWidth: 130 }}>
            {gefiltert.length !== gelistetePersonen.length
              ? `${zeilen.length} von ${gefiltert.length} Treffern (${gelistetePersonen.length} im Bestand) angezeigt`
              : `${zeilen.length} von ${gelistetePersonen.length} angezeigt`}</span>
          {importErlaubt(sitz) && <Btn onClick={akt.oeffneImport}>Importieren</Btn>}
          <Btn kind="primary" onClick={oeffneNeu}>Person hinzufügen</Btn>
        </Fussleiste>)}

      <Sheet open={neu} onClose={() => { setNeu(false); setNeuFehler(null); }} titel="Person hinzufügen" width={580}
        onVerwerfen={() => { leeren(); setNeu(false); setNeuFehler(null); }}>
        <div style={{ display: "grid", gap: 14 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
            <Field label="Vorname"><Inp id="neu-person-vorname" value={f.vorname} aria-invalid={neuFehler && !f.vorname ? "true" : undefined} aria-describedby={neuFehler ? "neu-person-fehler" : undefined} onChange={(e) => { setF({ ...f, vorname: e.target.value }); setNeuFehler(null); }} /></Field>
            <Field label="Nachname"><Inp id="neu-person-nachname" value={f.nachname} aria-invalid={neuFehler && !f.nachname ? "true" : undefined} aria-describedby={neuFehler ? "neu-person-fehler" : undefined} onChange={(e) => { setF({ ...f, nachname: e.target.value }); setNeuFehler(null); }} /></Field>
          </div>
          {neuFehler && <div id="neu-person-fehler" role="alert" style={{ color: C.danger, fontSize: 13, fontWeight: 600 }}>{neuFehler}</div>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
            <Field label="Funktion"><Sel value={f.funktion} onChange={(e) => setF({ ...f, funktion: e.target.value })}>
              <option value="">Nicht angegeben</option>
              {["Schichtleitung", "Stellvertretung", "Fachkraft", "Hilfskraft", "Auszubildende"].map((x) => <option key={x}>{x}</option>)}</Sel></Field>
            <Field label={m.einheitLabel}><Sel value={f.einheitId} onChange={(e) => setF({ ...f, einheitId: e.target.value })}>
              {m.einheiten.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Sel></Field>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 12 }}>
            <Field label="Wochenstunden" hint="Vorgabe des Betriebs — bitte prüfen."><Inp type="number" min={0} step="0.5" value={f.wochenstunden} onChange={(e) => { setF({ ...f, wochenstunden: e.target.value === "" ? "" : Number(e.target.value) }); setNeuFehler(null); }} /></Field>
            <Field label="Urlaubsanspruch" hint={f.arbeitstage.length
              ? `Nach ${f.arbeitstage.length} Arbeitstagen: ${n1(anspruchNachArbeitstagen(m, f.arbeitstage.length))} Tage (Referenz ${n1(urlaubsReferenz(m))} bei fünf Tagen) — bitte prüfen.`
              : `Referenz ${n1(urlaubsReferenz(m))} Tage bei fünf Arbeitstagen — bitte prüfen.`}><Inp type="number" min={0} value={f.urlaubsanspruch} onChange={(e) => { setF({ ...f, urlaubsanspruch: e.target.value === "" ? "" : Number(e.target.value), anspruchGeaendert: true }); setNeuFehler(null); }} /></Field>
            <Field label="Eintritt" hint="Leer lassen, wenn noch offen: Geplant und abgerechnet wird erst ab dem Eintrittsdatum."><Inp type="date" value={f.eintritt} onChange={(e) => setF({ ...f, eintritt: e.target.value })} /></Field>
          </div>
          <Field label="Personalnummer" hint="Optional. Je Betrieb einmalig; die Lohnausgabe führt die Person damit. Später unter Stammdaten der Person zu ergänzen.">
            <Inp value={f.personalnummer} maxLength={40} autoComplete="off" onChange={(e) => { setF({ ...f, personalnummer: e.target.value }); setNeuFehler(null); }} /></Field>
          <div>
            <Lab style={{ marginBottom: 8 }}>Arbeitstage (optional — für Urlaubstage und Gutschrift ohne Schichtfolge)</Lab>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} role="group" aria-label="Arbeitstage">
              {DOW.map((wt, i) => { const an = f.arbeitstage.includes(i);
                return <button key={i} type="button" className="btn btn-sm" aria-pressed={an}
                  style={{ background: an ? C.lineSoft : C.bg, color: an ? C.text : C.dimmer, fontWeight: 600, minWidth: 44 }}
                  onClick={() => { const tage = an ? f.arbeitstage.filter((x) => x !== i) : [...f.arbeitstage, i].sort((a, b) => a - b);
                    /* Vorbelegung folgt den Arbeitstagen, solange der Anspruch nicht von Hand geändert wurde. */
                    const v = anspruchNachArbeitstagen(m, tage.length);
                    setF({ ...f, arbeitstage: tage, urlaubsanspruch: f.anspruchGeaendert ? f.urlaubsanspruch : v === null ? urlaubsReferenz(m) : v }); }}>
                  {an && <Icon n="haken" size={13} strokeWidth={2.4} />}{wt}</button>; })}
            </div>
          </div>
          {/* ANW-T04-3: Folge des leeren Felds vor dem Speichern nennen; ein Datum setzt nur der ausdrückliche Klick. */}
          {!f.eintritt && <div role="status" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13, color: C.warn }}>
            <span style={{ flex: 1, minWidth: 220 }}>Ohne Eintritt wird die Person angelegt, aber noch nicht eingeplant.</span>
            <Btn size="sm" onClick={() => setF({ ...f, eintritt: heute() })}>Heute als Eintritt eintragen</Btn></div>}
          <Field label="Zugangsart" hint={rolleHinweis}>
            <Sel value={gewaehlteRolle} onChange={(e) => setF({ ...f, rolle: e.target.value })}>
              {ROLLEN.filter((x) => !x.extern && meineVergebbaren.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{rollenName(m, x.id)}</option>)}</Sel></Field>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <Btn kind="quiet" onClick={() => setNeu(false)}>Abbrechen</Btn>
            <Btn kind="primary" onClick={() => {
              if (!f.vorname.trim() || !f.nachname.trim()) {
                setNeuFehler("Bitte Vor- und Nachnamen angeben.");
                /* Fokus auf das erste ungültige Feld (Tastatur, Screenreader). */
                const feld = document.getElementById(!f.vorname.trim() ? "neu-person-vorname" : "neu-person-nachname");
                if (feld) feld.focus();
                return;
              }
              if (f.wochenstunden === "" || f.wochenstunden === null || f.wochenstunden === undefined || !Number.isFinite(Number(f.wochenstunden)) || Number(f.wochenstunden) < 0) {
                setNeuFehler("Bitte gültige Wochenstunden (ab 0) angeben.");
                return;
              }
              if (f.urlaubsanspruch === "" || f.urlaubsanspruch === null || f.urlaubsanspruch === undefined || !Number.isFinite(Number(f.urlaubsanspruch)) || Number(f.urlaubsanspruch) < 0) {
                setNeuFehler("Bitte einen gültigen Urlaubsanspruch (ab 0) angeben.");
                return;
              }
              if (!gewaehlteRolle) {
                setNeuFehler("Keine vergebbare Zugangsart verfügbar.");
                return;
              }
              /* Bei einer Absage (Eintritt, Personalnummer) bleibt das Blatt mit den Eingaben offen, statt sie zu verwerfen. */
              const r = akt.neuePerson({ ...f, wochenstunden: Number(f.wochenstunden), urlaubsanspruch: Number(f.urlaubsanspruch), rolle: gewaehlteRolle });
              if (r && r.fehler) { setNeuFehler(r.fehler); return; }
              setNeu(false); setNeuFehler(null); setF({ ...f, rolle: gewaehlteRolle, vorname: "", nachname: "", funktion: "", eintritt: "", personalnummer: "", arbeitstage: [], anspruchGeaendert: false, urlaubsanspruch: urlaubsReferenz(m) });
            }}>Hinzufügen</Btn>
          </div>
        </div>
      </Sheet>
    </div>);
}
