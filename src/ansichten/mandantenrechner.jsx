/* WP-39: aus src/App.jsx herausgeloest. */
import { useState, useMemo } from "react";
import { stufeVon, STUFEN, leistungenAnzeige, paketeAngebot } from "../stufen.js";
import { H1, Card, Lab, Seg, Inp, Sel, Btn, Rubrik, Pill, Haken } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { zahl, eur0, eur } from "../lib/format.js";
import Ringregler from "../ringregler.jsx";
import { TarifempfehlungKarte } from "../komponenten/tarifempfehlung-karte.jsx";
import { NUM } from "../ui/thema.js";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  jahresVorauszahlungBerechnen,
  preisRechnen,
  preisversion,
  zuCent,
} from "../../server/lib/preise.mjs";

const EINRICHTUNG_REIHENFOLGE = [
  ["selbst", "Selbsteinrichtung", false],
  ["basis", "Einrichtung Basis", false],
  ["business", "Einrichtung Business", false],
  ["enterpriseAb", "Einrichtung Enterprise", true],
  ["corporateAb", "Einrichtung Corporate", true],
  ["individualAb", "Einrichtung Individual", true],
];

/** Formatiert eine Paketzeile aus paketPosten() eindeutig mit Anzeigename und ohne doppelten Abzugstext. */
export function paketPostenText(pk, buchbarePakete) {
  const name = buchbarePakete.find((x) => x.id === pk.id)?.name || pk.id;
  const zusatz = pk.status === "angerechnet" ? `abz. ${eur(pk.anrechnung)}` : pk.status;
  return `${name} (${zusatz})`;
}

/* ------------------------------- Die Ansicht -----------------------------
   Der Mandantenrechner rechnet ausschließlich über preisRechnen der aktuellen
   Preisversion (AKTUELLE_PREISVERSION): kundenweite aktive Mitarbeitende bestimmen die
   Tarifstufe, dazu kommen flache Zusatzposten für Standorte, Planer und
   weitere Betriebsleiter sowie optionale Pakete, Add-ons, Intelligence,
   Support, Einrichtung und Zahlweise. */
export function Mandantenrechner() {
  /* Default-Tab "pro" (Business) entspricht der mittleren Zielstufe (P27-E1). */
  const [stufeId, setStufeId] = useState("pro");
  const [planer, setPlaner] = useState(1);
  const [betriebsleiter, setBetriebsleiter] = useState(1);
  const [standorte, setStandorte] = useState([25]);
  const [pakete, setPakete] = useState([]);
  const [addons, setAddons] = useState([]);
  const [intelligence, setIntelligence] = useState("");
  const [support, setSupport] = useState("standard");
  const [einrichtung, setEinrichtung] = useState("selbst");
  const [zahlweise, setZahlweise] = useState("monat");

  const pv = preisversion(AKTUELLE_PREISVERSION);
  const stufe = stufeVon(stufeId);
  const stdTarife = pv.tarife.filter((t) => t.id !== "individual" && typeof t.maxMitarbeiter === "number");
  const indTarif = pv.tarife.find((t) => t.id === "individual");
  const maSchwelle = pv.individuellAb.aktiveMitarbeiter;
  const buchbarePakete = useMemo(() => paketeAngebot().filter((x) => x.buchbar && typeof x.aufpreis === "number"), []);
  const addonOptionen = useMemo(() => Object.values(pv.addons || {}).filter((a) => a && typeof a.preis === "number"), [pv]);
  const supportOptionen = useMemo(() => (pv.support || []).filter((s) => s && typeof s.preis === "number"), [pv]);
  const einrichtungOptionen = useMemo(() => EINRICHTUNG_REIHENFOLGE
    .filter(([k]) => pv.einrichtung && typeof pv.einrichtung[k] === "number")
    .map(([id, label, abPreis]) => ({ id, label, abPreis, preis: pv.einrichtung[id] })), [pv]);
  const gewaehlteEinrichtung = einrichtungOptionen.find((x) => x.id === einrichtung) || einrichtungOptionen[0] || null;
  const gewaehlterSupport = supportOptionen.find((s) => s.id === support && s.aktiv !== false) || supportOptionen.find((s) => s.aktiv !== false) || null;
  const gewaehltesIntel = (pv.intelligence || []).find((x) => x.id === intelligence) || null;
  const rabattSatz = pv.rabatte && typeof pv.rabatte.jahresvorauszahlungProzent === "number"
    ? pv.rabatte.jahresvorauszahlungProzent
    : 0;

  const grenzenText = stdTarife.map((t) => `${t.name} bis ${zahl(t.maxMitarbeiter)} MA`).join(", ")
    + (indTarif && typeof maSchwelle === "number" ? `, ${indTarif.name} ab ${zahl(maSchwelle)} MA` : "");
  const inklText = (t) => (t.planerInklusive === null || t.standorteInklusive === null
    ? "Planer-Zugänge und Standorte nach Einzelangebot"
    : `${zahl(t.planerInklusive)} ${t.planerInklusive === 1 ? "Planer-Zugang" : "Planer-Zugänge"} und ${zahl(t.standorteInklusive)} Standort${t.standorteInklusive === 1 ? "" : "e"} sind enthalten`);
  const punkte = [
    ...stdTarife.map((t) => `${t.name} (${eur0(t.grund)}): ${t.standorteInklusive === 1 ? "1 Standort" : `bis ${zahl(t.standorteInklusive)} Standorte`}, bis ${zahl(t.maxMitarbeiter)} aktive Beschäftigte, ${zahl(t.planerInklusive)} Planer`
      + (t.paketeInklusive > 0 ? `, ${zahl(t.paketeInklusive)} Branchenpakete nach Kundenwahl inklusive.` : ".")),
    ...(indTarif ? [`${indTarif.name} (${indTarif.abPreis ? "ab " : ""}${eur0(indTarif.grund)}): ab ${zahl(maSchwelle)} aktiven Mitarbeitenden oder bei Sonderanforderungen, Preis auf Anfrage, Konditionen nach Einzelangebot.`] : []),
    `Zusatzplaner ${eur0(pv.zusatzPlaner)} netto/Monat`
      + (typeof pv.zusatzStandort === "number" ? `, Zusatzstandort ${eur0(pv.zusatzStandort)} netto/Monat` : "")
      + (typeof pv.zusatzBetriebsleiter === "number" ? `, Zusatz-Betriebsleiter ab 2. ${eur0(pv.zusatzBetriebsleiter)} netto/Monat.` : ".")
      + " Erster Betriebsleiter kostenlos (nicht gegen die Großkundenschwelle); weitere Betriebsleiter und Sub-Planer mit eigenen Planungsrechten zählen als Planer (Sub-Planer ohne eigene Planungsrechte bleiben kostenlos; jede natürliche Person zählt nur einmal)."
      + ` Altverträge ≤ ${PREISVERSION_1219}: 15 gezählte Planer + erster Betriebsleiter = Standardangebot; ab 16 gezählten Planern = individuelles Angebot.`,
  ];

  /* Preisquelle (P-1): die Stufen der aktuellen Version, nicht die db.tarife-Kopie. */
  const alle = useMemo(() => {
    const einmalig = gewaehlteEinrichtung && gewaehlteEinrichtung.preis > 0
      ? [{ art: "einrichtung", id: gewaehlteEinrichtung.id, text: gewaehlteEinrichtung.label, betrag: gewaehlteEinrichtung.preis }]
      : [];
    const summe = (liste) => liste.reduce((s, x) => s + zuCent(x.betrag), 0) / 100;
    return STUFEN.map((t) => {
      const r = preisRechnen(AKTUELLE_PREISVERSION, {
        tarif: t.id,
        planer,
        betriebsleiter,
        standortPersonen: standorte,
        pakete,
        addons,
        intelligence: gewaehltesIntel ? gewaehltesIntel.id : null,
        support: gewaehlterSupport ? gewaehlterSupport.id : null,
        einmalig,
        zahlweise,
      });
      const planerPosten = r.posten.find((x) => x.art === "planer");
      const blPosten = r.posten.find((x) => x.art === "betriebsleiter");
      const standortPosten = r.posten.filter((x) => x.art === "standort");
      const paketPosten = r.posten.filter((x) => x.art === "paket");
      const addonPosten = r.posten.filter((x) => x.art === "addon");
      const supportPosten = r.posten.find((x) => x.art === "support");
      const intelPosten = r.posten.find((x) => x.art === "intelligence");
      const einrichtungSummeCent = r.posten.filter((x) => x.einmalig).reduce((s, x) => s + zuCent(x.betrag), 0);
      const monatOhneEinrCent = zuCent(r.zwischensumme) - einrichtungSummeCent;
      const rabattMonatCent = r.rabatt ? zuCent(r.rabatt.betrag) : 0;
      const jv = zahlweise === "jahr" && r.rabatt
        ? jahresVorauszahlungBerechnen(r.rabatt.basis, r.rabatt.prozent)
        : null;
      const rabattJahrCent = jv ? zuCent(jv.rabattBetrag) : 0;
      const jahresGesamtCent = zahlweise === "jahr" ? Math.max(0, monatOhneEinrCent * 12 - rabattJahrCent) : 0;
      return {
        stufe: t,
        rechnung: r,
        planerGesamt: planer + Math.max(0, betriebsleiter - (t.kostenloseBetriebsleiter || 0)),
        zusatzPlaner: planerPosten ? planerPosten.menge : 0,
        summePlaner: planerPosten ? planerPosten.betrag : 0,
        zusatzBL: blPosten ? blPosten.menge : 0,
        summeBL: blPosten ? blPosten.betrag : 0,
        zuschlagAnzahl: standortPosten.reduce((s, x) => s + (x.menge ?? 1), 0),
        summeStandorte: summe(standortPosten),
        paketPosten,
        summePakete: summe(paketPosten),
        summeAddons: summe(addonPosten),
        summeSupport: supportPosten ? supportPosten.betrag : 0,
        summeIntel: intelPosten ? intelPosten.betrag : 0,
        summeEinrichtung: einrichtungSummeCent / 100,
        rabattJahr: rabattJahrCent / 100,
        monatNetto: Math.max(0, monatOhneEinrCent - rabattMonatCent) / 100,
        jahresGesamt: jahresGesamtCent / 100,
        kontaktEmpfohlen: r.individuellesAngebot,
      };
    });
  }, [planer, betriebsleiter, standorte, pakete, addons, gewaehltesIntel, gewaehlterSupport, gewaehlteEinrichtung, zahlweise]);
  const p = alle.find((a) => a.stufe.id === stufe.id) || alle[0];

  const empfehlungEingabe = useMemo(() => ({
    standortPersonen: standorte,
    mitarbeiter: standorte.reduce((a, n) => a + n, 0),
    planer,
    betriebsleitungen: betriebsleiter,
    branchenpakete: pakete,
    addons,
    kiStufe: gewaehltesIntel ? gewaehltesIntel.id : null,
    supportStufe: gewaehlterSupport ? gewaehlterSupport.id : "standard",
    einrichtung: gewaehlteEinrichtung ? gewaehlteEinrichtung.id : "selbst",
    zahlweise,
    preisversion: AKTUELLE_PREISVERSION,
  }), [standorte, planer, betriebsleiter, pakete, addons, gewaehltesIntel, gewaehlterSupport, gewaehlteEinrichtung, zahlweise]);

  const aendereStandort = (i, wert) => setStandorte((s) => s.map((x, ix) => (ix === i ? (Number.isFinite(wert) ? Math.max(0, Math.round(wert)) : 0) : x)));
  const togglePaket = (id) => {
    if (!buchbarePakete.some((x) => x.id === id)) return;
    setPakete((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };
  const toggleAddon = (id) => {
    if (!addonOptionen.some((x) => x.id === id)) return;
    setAddons((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };
  const waehleSupport = (id) => {
    const eintrag = supportOptionen.find((s) => s.id === id);
    if (eintrag && eintrag.aktiv !== false) setSupport(id);
  };

  const gleichGross = standorte.every((n) => n === standorte[0]);
  const leitgroesse = standorte.length ? Math.max(...standorte) : 25;
  const setzeAnzahl = (n) => setStandorte((s) => (n <= s.length
    ? s.slice(0, n)
    : [...s, ...Array(n - s.length).fill(s.length ? s[s.length - 1] : 25)]));
  const setzeGroesse = (g) => setStandorte((s) => s.map(() => g));
  const hatAbAddon = addonOptionen.some((x) => x.abPreis && addons.includes(x.id));

  return (
    <div>
      <H1 rubrik="Betreiber"
        sub={`Tarif, Planer-Zugänge, Standorte und aktive Beschäftigte nach Preisversion ${AKTUELLE_PREISVERSION}`
          + (typeof pv.zusatzStandort === "number"
            ? ` — zusätzliche Standorte pauschal ${eur0(pv.zusatzStandort)}/Monat.`
            : " — ohne zusätzliche Standortpauschalen innerhalb der Standardtarife.")}
        >Mandantenrechner</H1>

      {/* Eingaben */}
      <Card style={{ padding: 26, marginBottom: 20 }}>
        <div style={{ marginBottom: 24, maxWidth: "100%" }}>
          <Lab style={{ marginBottom: 9 }}>Stufe</Lab>
          <div style={{ maxWidth: "100%", overflowX: "auto" }}>
            <Seg value={stufeId} onChange={setStufeId}
              options={STUFEN.map((s) => ({ id: s.id, label: s.name }))} />
          </div>
          <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 10, lineHeight: 1.5 }}>
            {inklText(stufe)} ({grenzenText}).
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))", gap: 26 }}>
          <Ringregler
            beschriftung="Planer-Zugänge" einheit="Zugänge" groesse={190}
            min={0} max={20} schritt={1} wert={planer} onChange={setPlaner}
            hinweis="Der erste Betriebsleiter ist kostenlos und zählt nicht zur Großkundenschwelle; weitere Betriebsleiter, aktive Planer und Sub-Planer mit eigenen Planungsrechten zählen als Planer-Zugang (jede natürliche Person nur einmal). Sub-Planer ohne eigene Planungsrechte, Beschäftigte ohne Planungsrecht und Betriebsrat bleiben kostenlos." />
          <Ringregler
            beschriftung="Standorte" einheit="Standorte" groesse={190}
            min={1} max={30} schritt={1} wert={standorte.length} onChange={setzeAnzahl}
            hinweis={typeof pv.zusatzStandort === "number"
              ? `Eigenständige Einsatzorte. Zusätzliche Standorte über dem Tarifkontingent kosten pauschal ${eur0(pv.zusatzStandort)} netto/Monat.`
              : "Eigenständige Einsatzorte."} />
          <Ringregler
            beschriftung="Personen je Standort" einheit="Personen" groesse={190}
            min={5} max={300} schritt={5} wert={leitgroesse} onChange={setzeGroesse}
            hinweis={gleichGross
              ? `Bestimmt die Tarifstufe (${grenzenText}).`
              : "Die Standorte unten sind unterschiedlich groß; der Ring zeigt den größten. Wer ihn bewegt, setzt alle auf dieselbe Größe."} />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 200px), 1fr))", gap: 14, marginTop: 22 }}>
          <div>
            <label htmlFor="mr-betriebsleiter" style={{ display: "block", fontSize: 12, fontWeight: 500, color: C.dim, marginBottom: 6 }}>
              Aktive Betriebsleiter (1. inklusive)
            </label>
            <Inp id="mr-betriebsleiter" type="number" min={0} max={20} step={1} value={betriebsleiter}
              onChange={(ev) => {
                const v = Number(ev.target.value);
                if (Number.isFinite(v)) setBetriebsleiter(Math.max(0, Math.min(20, Math.round(v))));
              }} />
          </div>
          <div>
            <label htmlFor="mr-zahlweise" style={{ display: "block", fontSize: 12, fontWeight: 500, color: C.dim, marginBottom: 6 }}>
              Zahlweise
            </label>
            <Sel id="mr-zahlweise" value={zahlweise} onChange={(ev) => setZahlweise(ev.target.value === "jahr" ? "jahr" : "monat")}>
              <option value="monat">Monatlich</option>
              <option value="jahr">Jährlich ({zahl(rabattSatz)} % Nachlass)</option>
            </Sel>
          </div>
          <div>
            <label htmlFor="mr-intel" style={{ display: "block", fontSize: 12, fontWeight: 500, color: C.dim, marginBottom: 6 }}>
              Intelligence (freiwillig)
            </label>
            <Sel id="mr-intel" value={intelligence} onChange={(ev) => setIntelligence(ev.target.value)}>
              <option value="">Ohne Intelligence</option>
              {(pv.intelligence || []).map((t) => {
                const mengeText = typeof t.einheiten === "number"
                  ? `, ${zahl(t.einheiten)} Einh.`
                  : (typeof t.credits === "number" ? `, ${zahl(t.credits)} Cr.` : ", auf Anfrage");
                return (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.abPreis ? "ab " : ""}{eur0(t.preis)}/Mon.{mengeText})
                  </option>
                );
              })}
            </Sel>
          </div>
          <div>
            <label htmlFor="mr-support" style={{ display: "block", fontSize: 12, fontWeight: 500, color: C.dim, marginBottom: 6 }}>
              Support
            </label>
            <Sel id="mr-support" value={gewaehlterSupport ? gewaehlterSupport.id : "standard"} onChange={(ev) => waehleSupport(ev.target.value)}>
              {supportOptionen.map((s) => (
                <option key={s.id} value={s.id} disabled={s.aktiv === false}>
                  {s.name} ({eur0(s.preis)}/Mon.{s.aktiv === false ? ", noch nicht aktiv" : ""})
                </option>
              ))}
            </Sel>
          </div>
          <div>
            <label htmlFor="mr-einrichtung" style={{ display: "block", fontSize: 12, fontWeight: 500, color: C.dim, marginBottom: 6 }}>
              Einrichtung (einmalig)
            </label>
            <Sel id="mr-einrichtung" value={gewaehlteEinrichtung ? gewaehlteEinrichtung.id : "selbst"} onChange={(ev) => setEinrichtung(ev.target.value)}>
              {einrichtungOptionen.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.label} ({e.abPreis ? "ab " : ""}{eur0(e.preis)})
                </option>
              ))}
            </Sel>
          </div>
        </div>

        {buchbarePakete.length > 0 && (
          <fieldset style={{ border: "none", padding: 0, margin: "20px 0 0" }}>
            <legend style={{ fontSize: 12, fontWeight: 500, color: C.dim, marginBottom: 8 }}>Branchenpakete</legend>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
              {buchbarePakete.map((pk) => (
                <label key={pk.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                  <input type="checkbox" checked={pakete.includes(pk.id)} onChange={() => togglePaket(pk.id)} />
                  <span>{pk.name} (+{eur0(pk.aufpreis)})</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {addonOptionen.length > 0 && (
          <fieldset style={{ border: "none", padding: 0, margin: "16px 0 0" }}>
            <legend style={{ fontSize: 12, fontWeight: 500, color: C.dim, marginBottom: 8 }}>Add-ons</legend>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
              {addonOptionen.map((a) => (
                <label key={a.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                  <input type="checkbox" checked={addons.includes(a.id)} onChange={() => toggleAddon(a.id)} />
                  <span>{a.name} ({a.abPreis ? "ab " : ""}+{eur0(a.preis)})</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <details style={{ marginTop: 22 }}>
          <summary style={{ cursor: "pointer", fontSize: 13, color: C.dimmer, padding: "6px 0" }}>
            Standorte einzeln angeben</summary>
          <div style={{ display: "grid", gap: 8, marginTop: 12, maxWidth: 420 }}>
            {standorte.map((n, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Inp type="number" min={0} value={n} style={{ width: 90 }}
                  aria-label={`Personen an Standort ${i + 1}`}
                  onChange={(ev) => { const v = Number(ev.target.value); if (Number.isFinite(v)) aendereStandort(i, v); }} />
                <span style={{ fontSize: 12.5, color: C.dimmer }}>Personen</span>
                <span style={{ flex: 1 }} />
                {standorte.length > 1 && (
                  <Btn size="sm" kind="quiet"
                    onClick={() => setStandorte((s) => s.filter((_, ix) => ix !== i))}>Entfernen</Btn>)}
              </div>))}
            {standorte.length < 30 && (
              <Btn size="sm" onClick={() => setStandorte((s) => [...s, 15])}>Standort hinzufügen</Btn>)}
          </div>
        </details>
      </Card>

      {p.kontaktEmpfohlen && (
        <Card style={{ padding: 22, marginBottom: 16, background: C.warnLight }}>
          <div role="status">
          <div style={{ fontSize: 15.5, fontWeight: 650, color: C.warn, marginBottom: 8 }}>
            Sprich uns an</div>
          <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.6, maxWidth: 720 }}>
            Mit {zahl(p.planerGesamt)} Planer-Zugängen und {zahl(standorte.length)} Standorten ({zahl(standorte.reduce((a, n) => a + n, 0))} aktive Beschäftigte)
            liegt dieser Betrieb über der Standardtarif-Grenze ({typeof maSchwelle === "number" ? `> ${zahl(maSchwelle - 1)} aktive Mitarbeitende; Individual ab ${zahl(maSchwelle)}` : "Einzelangebot"}).
            Ein Betrieb dieser Größe bekommt ein individuelles Angebot.
          </div>
          </div>
        </Card>)}

      <Lab style={{ marginBottom: 12 }}>Was es monatlich kostet</Lab>
      <div aria-live="polite" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 250px), 1fr))", gap: 14 }}>
        {alle.map((a) => {
          const best = a.stufe.id === stufe.id;
          return (
            <Card key={a.stufe.id} glanz={best}
              style={{ padding: 24, outline: best ? `2px solid ${C.accent}` : "none" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
                <Rubrik>{a.stufe.name}</Rubrik>
                {a.kontaktEmpfohlen && <Pill size="sm" tone="warn">Sprich uns an</Pill>}
              </div>
              <div style={{ fontSize: 34, fontWeight: 300, letterSpacing: "-.04em", ...NUM }}>
                {a.kontaktEmpfohlen ? "—" : eur0(a.monatNetto)}</div>
              <div style={{ fontSize: 13, color: C.dim, marginTop: 5 }}>je Monat, netto</div>
              <div style={{ marginTop: 18, paddingTop: 15, borderTop: `1px solid ${C.lineSoft}`,
                display: "grid", gap: 7, fontSize: 13 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: C.dimmer }}>Grundgebühr</span>
                  <span style={NUM}>{a.stufe.id === "individual" && indTarif?.abPreis ? `ab ${eur(a.stufe.grund)}` : eur(a.stufe.grund)}</span></div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: C.dimmer }}>{zahl(a.zusatzPlaner)} zusätzliche{a.zusatzPlaner === 1 ? "r" : ""} Planer</span>
                  <span style={NUM}>{eur(a.summePlaner)}</span></div>
                {a.zusatzBL > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: C.dimmer }}>{zahl(a.zusatzBL)} zusätzliche{a.zusatzBL === 1 ? "r" : ""} Betriebsleiter</span>
                    <span style={NUM}>{eur(a.summeBL)}</span></div>
                )}
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: C.dimmer }}>{zahl(a.zuschlagAnzahl)} zuschlagspflichtige{a.zuschlagAnzahl === 1 ? "r Standort" : " Standorte"}</span>
                  <span style={NUM}>{eur(a.summeStandorte)}</span></div>
                {a.paketPosten.map((pk) => (
                  <div key={pk.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ color: C.dimmer }}>{paketPostenText(pk, buchbarePakete)}</span>
                    <span style={NUM}>{eur(pk.betrag)}</span></div>
                ))}
                {a.summeAddons > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: C.dimmer }}>Add-ons{hatAbAddon ? " (ab)" : ""}</span>
                    <span style={NUM}>{eur(a.summeAddons)}</span></div>
                )}
                {a.summeSupport > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: C.dimmer }}>Support {gewaehlterSupport ? gewaehlterSupport.name : ""}</span>
                    <span style={NUM}>{eur(a.summeSupport)}</span></div>
                )}
                {a.summeIntel > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: C.dimmer }}>{gewaehltesIntel ? gewaehltesIntel.name : "Intelligence"}{gewaehltesIntel?.abPreis ? " (ab)" : ""}</span>
                    <span style={NUM}>{eur(a.summeIntel)}</span></div>
                )}
                {a.rabattJahr > 0 && !a.kontaktEmpfohlen && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: C.dimmer }}>Jahresrabatt {zahl(rabattSatz)} % (12 Mon.)</span>
                    <span style={NUM}>−{eur(a.rabattJahr)}</span></div>
                )}
                {zahlweise === "jahr" && !a.kontaktEmpfohlen && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: C.dimmer }}>Jahresbetrag (12 Mon.)</span>
                    <span style={NUM}>{eur(a.jahresGesamt)}</span></div>
                )}
                {a.summeEinrichtung > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: C.dimmer }}>Einrichtung (einmalig{gewaehlteEinrichtung?.abPreis ? ", ab" : ""})</span>
                    <span style={NUM}>{eur(a.summeEinrichtung)}</span></div>
                )}
              </div>
              <div style={{ fontSize: 12, color: C.dimmer, marginTop: 12, lineHeight: 1.5 }}>
                {a.stufe.id === "individual"
                  ? "Umfang, Planer-Zugänge, Standorte und Branchenpakete nach Vereinbarung"
                  : leistungenAnzeige(a.stufe.leistungen, undefined, undefined, a.stufe.paketeFrei).slice(0, 3).join(" · ")}
              </div>
            </Card>);
        })}
      </div>

      <div style={{ marginTop: 20 }}>
        <TarifempfehlungKarte eingabe={empfehlungEingabe} />
      </div>

      <Card style={{ marginTop: 20, padding: 22 }}>
        <Lab style={{ marginBottom: 11 }}>Wie sich der Preis zusammensetzt</Lab>
        <Haken punkte={punkte} />
        <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 14, lineHeight: 1.55 }}>
          Zuzüglich gesetzlicher Umsatzsteuer (19 %, B-04 Regelbesteuerung). Berechnung auf Basis der aktuellen Preisversion {AKTUELLE_PREISVERSION}
          {" "}(Zentrale Preisquelle; historische Verträge unter {AKTUELLE_PREISVERSION !== PREISVERSION_2027 ? `${PREISVERSION_2027}, ` : ""}{PREISVERSION_1219} und {PREISVERSION_1211} bleiben unverändert).
          {" "}Kostenpflichtige Online-Buchung ist deaktiviert.
        </div>
      </Card>
    </div>);
}

/* ==========================================================================
   ANTRÄGE — GETEILTE ANSICHT
   Links die Liste mit Auswahl und Sammelaktionen, rechts die Kapazität der
   nächsten acht Wochen. Wer einen Antrag auswählt, sieht sofort, welche
   Wochen dadurch kippen. Vollständig über die Tastatur bedienbar.
   ========================================================================== */
