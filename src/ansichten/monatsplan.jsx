/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo, useCallback, Fragment } from "react";
import { monatAbgeschlossen } from "../../server/lib/monatsabschluss-stand.mjs";
import { einheitAm, schichtfolgeOffen, einheitenImZeitraum, einheitDienst, abweichendVomBetriebsmodell, imDienst, schichtmodellWirkungAm, landFuerEinheit } from "../../server/lib/fachpruefung.mjs";
import { schichtmodellHinweis } from "../lib/schichtmodell-schalter.js";
import { pad, pISO, dow, dim_, dauer, addDays, montag, isoKw } from "../regelwerk.js";
import { C } from "../farben.js";
import { Card, Lab, Leer, Schalter, Filterleiste, Planzelle, Btn, Sel, Seg, H1, Pill } from "../ui/bausteine.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { lesbar, NUM } from "../ui/thema.js";
import { DOW, DOW_LANG, MON, heute, fLang } from "../lib/datum.js";
import { n1, dienstZeiten } from "../lib/format.js";
import { Zeitwahl } from "../gestalt/ansichten.jsx";
import { feiertag } from "../../server/lib/feiertage.mjs";
import { Freigabeleiste, FreigabeKnopf } from "./freigabeleiste.jsx"; import { entwurfAktiv, planungsStand } from "../lib/entwurfsansicht.js";
import { Wochenliste, wochenAnkerFuerMonat, wochenTage, wochenBereichText } from "./wochenliste.jsx";
import { RegelsperreHinweis } from "./tagesdetail.jsx";   // ANW-T03-1
import { Monatskennzahlen, monatsPruefstand } from "../komponenten/monatskopf.jsx";
import { Tagesfazit } from "./tagesfazit.jsx";
import { Anheftungen } from "./anheftungen.jsx";
import { PlanerVerteilung } from "./planer-steuerung.jsx";
import { PlanerVorschlag } from "./planer-vorschlag.jsx"; import { PlanGutachten } from "./intelligence/Gutachten.jsx";
import { PlanerVerbessern } from "../komponenten/planer-verbessern.jsx";
import { Personenzeilen, personenSichtbar, stundenSichtbar } from "./monatsplan-personen.jsx";
import { useListenFenster, ListenFensterLeiste } from "../lib/listenfenster.js";
import { PLANER_AN } from "../../server/lib/engine/planer.mjs";
import { Standortwahl, Standortleiste } from "../ui/leisten.jsx"; import { PlanGlas, SchichtChip } from "../crystal15/PlanGlas.jsx";
import { aktiveImZeitraum, besetzung, personTag, darfEinheit, teamAuslastung, freigabeStand, ALLE_STANDORTE, einheitenAmStandort, sollAnzeige, besetztText, BEDARF_OFFEN_TEXT } from "../lib/fachlogik.js";
import { darf } from "../lib/berechtigung.js";
import { anzahlWort } from "../lib/rollen.js";
import { zelleBedienbar } from "../ui/raster.js";
import { monatsLage, monatsIndexBereich, zaehleAenderungenImMonat } from "../lib/planhilfen.js";
import { PlanungsreifeKarte } from "./automatisierung/PlanungsreifeKarte.jsx";
import { useTouchPlanung } from "../tablet/useTouchPlanung.js";
import { TabletMonatsplanWerkzeugleiste } from "../tablet/TabletMonatsplanWerkzeugleiste.jsx";
import { useRef, useEffect } from "react";

/* WP-40 (WCAG 2.5.3 Label in Name): Der zugängliche Name einer Plan-Zelle beginnt mit dem, was sichtbar in ihr steht
   (Kopf: „So“ bzw. „Fei“ und „01“; Einheit: Kürzel und „2 ab“; Besetzung: „3/4“), danach folgt die Erklärung.
   Kopfzellen beginnen weiter mit „Tag · “ (pruefungen/browser/geraete-wp21-ablaeufe.mjs sucht danach). */
function kopfName(d, fei, eng) {
  const t = pISO(d);
  return `Tag · ${fei ? "Fei" : DOW[dow(d)]}, ${pad(t.getDate())}. ${MON[t.getMonth()]} ${t.getFullYear()}`
    + `${fei ? ` · ${fei} · ${DOW_LANG[dow(d)]}` : ""}${eng ? " · Engpass" : ""}`;
}

export function Monatsplan({ sitz, ym, setYm, oeffneTag, akt, schmal,
  standortId = ALLE_STANDORTE, setStandortId = () => {}, entwurf = null, istTablet = false, gehZu = null }) {
  const [suche, setSuche] = useState("");
  const [filterDienst, setFilterDienst] = useState("");
  const [nurKnapp, setNurKnapp] = useState(false);
  const [woche, setWoche] = useState(false);   // Referenz 08: Woche (Wochenliste) oder Monat (Raster)
  /* Design-Abgleich 08 (W3): Personenzeilen unter den Gruppenzeilen, ab 1440 px an (monatsplan-personen.jsx). */
  const [personen, setPersonen] = useState(() => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(min-width: 1440px)").matches);
  const [filterQual, setFilterQual] = useState("");
  const [filterTeam, setFilterTeam] = useState("");
  const [aktionenOffen, setAktionenOffen] = useState(false);
  const [hilfeOffen, setHilfeOffen] = useState(false);
  const aktionenRef = useRef(null);
  const aktionenKnopfRef = useRef(null);
  const hilfeRef = useRef(null);
  const hilfeKnopfRef = useRef(null);
  useEffect(() => {
    if (!aktionenOffen && !hilfeOffen) return undefined;
    const aufAussenKlick = (e) => {
      if (aktionenOffen && aktionenRef.current && !aktionenRef.current.contains(e.target)) setAktionenOffen(false);
      if (hilfeOffen && hilfeRef.current && !hilfeRef.current.contains(e.target)) setHilfeOffen(false);
    };
    document.addEventListener("pointerdown", aufAussenKlick);
    return () => document.removeEventListener("pointerdown", aufAussenKlick);
  }, [aktionenOffen, hilfeOffen]);
  const [tabletDichte, setTabletDichte] = useState("kompakt");
  const m = sitz.mandant;
  const darfVerschieben = istTablet && !schmal && !woche && !monatAbgeschlossen(m, ym) && typeof akt?.verschiebeTabletDienst === "function"
    && (darf(sitz, "plan.edit.unit") || darf(sitz, "plan.edit.all"));
  const entwurfsbetrieb = entwurfAktiv(m);
  const sichtSchluessel = JSON.stringify([m.id, sitz.person?.id, sitz.person?.rolle, sitz.person?.bereich,
    sitz.zugangRolle, ym, entwurfsbetrieb, darfVerschieben]);
  const verlaufsKontext = useMemo(() => ({ sichtSchluessel }), [sichtSchluessel]);
  const [modus, setModus] = useState(false);
  const [vorschau, setVorschau] = useState(null);
  const [meldung, setMeldung] = useState("");
  const [speichert, setSpeichert] = useState(false);
  const sperre = useRef(false);
  const kontextRef = useRef(verlaufsKontext);
  kontextRef.current = verlaufsKontext;
  const verschiebeRef = useRef(null);
  const keinKlick = useRef(false);
  const aktiv = modus && darfVerschieben && personen;
  const arbeitsstand = useMemo(() => aktiv ? planungsStand(m, ym) : m, [aktiv, m, ym]);
  const onAblegen = useCallback(({ quelle, ziel }) => {
      if (!aktiv || sperre.current || vorschau || !quelle || !ziel || quelle.dienstart === "-" || ziel.dienstart !== "-") return;
      setMeldung("");
      setVorschau({ quelle, ziel });
  }, [aktiv, vorschau]);
  const touch = useTouchPlanung({ verlaufsKontext, uebernahmeLaeuft: speichert, onAblegen });
  const { tippQuelle, dragZiel, ablageAnmelden, erzeugeZeigerProps, tippVerschiebenAbbrechen,
    tippVerschiebenStarten, tippZielAnwenden } = touch;
  const gesperrt = speichert || touch.verlaufLaeuft;
  const abbrechen = () => {
    tippVerschiebenAbbrechen();
    setVorschau(null);
    setModus(false);
    setMeldung("");
  };
  useEffect(() => {
    setModus(false);
    setMeldung("");
  }, [verlaufsKontext]);
  useEffect(() => {
    if (!personen) setModus(false);
    if (vorschau) tippVerschiebenAbbrechen();
  }, [personen, vorschau, tippVerschiebenAbbrechen]);
  useEffect(() => {
    setVorschau(null);
    tippVerschiebenAbbrechen();
  }, [verlaufsKontext, personen, standortId, suche, filterQual, filterTeam, tippVerschiebenAbbrechen]);

  // Die Umkehrung verwendet dieselbe bestätigte Doppeländerung mit dem aktuellen Aktionskontext.
  verschiebeRef.current = async (quelle, ziel, kontext, buchen) => {
    if (sperre.current || !darfVerschieben || kontext !== verlaufsKontext) return false;
    sperre.current = true;
    setSpeichert(true);
    setVorschau(null);
    setMeldung("");
    const unklar = "Speicherung nicht bestätigt. Bitte vor einer weiteren Änderung den Plan neu laden.";
    try {
      const antwort = await akt.verschiebeTabletDienst(quelle, ziel);
      if (kontext !== kontextRef.current) return false;
      if (antwort?.ok !== true) {
        setMeldung(antwort?.fehler || unklar);
        return false;
      }
      if (buchen) buchen({
        beschreibung: "Dienst vom " + fLang(quelle.datum) + " nach " + fLang(ziel.datum),
        rueckgaengig: () => verschiebeRef.current({ ...ziel, dienstart: quelle.dienstart }, { ...quelle, dienstart: "-" }, kontext),
        wiederholen: () => verschiebeRef.current(quelle, ziel, kontext),
      });
      setMeldung(antwort.entwurf ? "Im Entwurf gespeichert. Die Veröffentlichung steht aus." : "Dienstverschiebung gespeichert.");
      return true;
    } catch {
      if (kontext === kontextRef.current) setMeldung(unklar);
      return false;
    } finally {
      sperre.current = false;
      setSpeichert(false);
    }
  };

  const zellenAktion = useMemo(() => aktiv ? (p, datum, einheit, tag, da) => {
    if (gesperrt || vorschau) return { text: "Auswahl gesperrt", gesperrt: true };
    if (p.anonym || !einheit || !einheitAm(p, datum) || !darfEinheit(sitz, einheitAm(p, datum))
      || tag.abwesenheit || tag.quelle === "entwurf" || schichtfolgeOffen(p, datum) || (tag.dienstId && !da)) return null;
    const daten = { mitarbeiterId: p.id, datum, dienstart: da?.id ?? "-", mandantId: m.id };
    const id = JSON.stringify([p.id, datum]);
    const q = tippQuelle;
    const markiert = q?.mitarbeiterId === p.id && q.datum === datum;
    if (!da) return {
      ref: (el) => { ablageAnmelden(id, el, daten); },
      text: "als Ziel wählen",
      waehle: () => {
        if (q) tippZielAnwenden(daten);
        else setMeldung("Zuerst einen Dienst wählen.");
      },
      markiert: dragZiel?.mitarbeiterId === p.id && dragZiel.datum === datum,
    };
    const zeiger = erzeugeZeigerProps(id, daten);
    return {
      text: markiert ? "Auswahl aufheben" : "zum Verschieben wählen",
      markiert,
      waehle: (ev) => {
        if (ev?.detail && keinKlick.current) return;
        setMeldung("");
        if (markiert) tippVerschiebenAbbrechen();
        else tippVerschiebenStarten(daten);
      },
      zeiger: {
        ...zeiger,
        onPointerDown: (ev) => {
          if (ev.button !== 0) return;
          keinKlick.current = false;
          ev.currentTarget.setPointerCapture?.(ev.pointerId);
          zeiger.onPointerDown(ev);
        },
        onPointerCancel: (ev) => { keinKlick.current = true; zeiger.onPointerCancel(ev); },
        onPointerUp: (ev) => { keinKlick.current = zeiger.onPointerUp(ev) !== "tap"; },
        onContextMenu: (ev) => ev.preventDefault(),
      },
    };
  } : null, [aktiv, gesperrt, vorschau, sitz, m.id, tippQuelle, dragZiel, ablageAnmelden, erzeugeZeigerProps,
    tippVerschiebenAbbrechen, tippVerschiebenStarten, tippZielAnwenden]);
  const dienstarten = useMemo(() => (Array.isArray(m.dienstarten) ? m.dienstarten : []), [m.dienstarten]);
  const [y, mo] = ym.split("-").map(Number);
  const n = dim_(y, mo - 1);
  const tage = useMemo(() => Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`), [ym, n]);
  const map = useMemo(() => Object.fromEntries(dienstarten.map((d) => [d.id, d])), [dienstarten]);
  const d0 = heute();
  const [wochenAnker, setWochenAnker] = useState(() => wochenAnkerFuerMonat(ym, d0));
  const [heuteSignal, setHeuteSignal] = useState(0);
  const vorherYmRef = useRef(ym);
  useEffect(() => {
    if (vorherYmRef.current !== ym) {
      vorherYmRef.current = ym;
      setWochenAnker((aktuell) => {
        const wt = wochenTage(aktuell);
        if (wt.some((t) => t.slice(0, 7) === ym)) return aktuell;
        return wochenAnkerFuerMonat(ym, d0);
      });
    }
  }, [ym, d0]);
  const wochenTageListe = useMemo(() => wochenTage(wochenAnker), [wochenAnker]);
  const wochenBereich = useMemo(() => wochenBereichText(wochenTageListe), [wochenTageListe]);
  const wochenKw = wochenTageListe.length ? isoKw(wochenTageListe[0]) : null;
  const wochenAnsichtAktiv = schmal || woche;
  const bes = useMemo(() => Object.fromEntries(tage.map((d) => [d, besetzung(m, d)])), [m, tage]);
  const shift = (k) => {
    const d = new Date(y, mo - 1 + k, 1);
    const zielYm = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    setWochenAnker(wochenAnkerFuerMonat(zielYm, d0));
    setYm(zielYm);
  };
  const setzeWochenAnker = (neuDatum) => {
    const anker = montag(neuDatum);
    setWochenAnker(anker);
    const zielYm = anker.slice(0, 7);
    if (zielYm !== ym) setYm(zielYm);
  };
  const wocheVerschieben = (delta) => setzeWochenAnker(addDays(wochenAnker, delta * 7));
  const geheZuHeute = () => {
    setWochenAnker(montag(d0));
    setHeuteSignal((s) => s + 1);
    setYm(d0.slice(0, 7));
  };
  const lage = useMemo(() => monatsLage(m, tage, bes), [m, tage, bes]);
  const lageMap = useMemo(() => new Map(lage.tage.map((x) => [x.datum, x])), [lage.tage]);
  const ta = useMemo(() => teamAuslastung(m, ym, tage[0], standortId), [m, ym, tage, standortId]);
  const wochenDaten = useMemo(() => {
    if (!wochenAnsichtAktiv) return { bes, lage };
    const fremd = wochenTageListe.filter((d) => !bes[d]);
    if (!fremd.length) return { bes, lage };
    const extraBes = Object.fromEntries(fremd.map((d) => [d, besetzung(m, d)]));
    const gesamtBes = { ...bes, ...extraBes };
    const extraLage = monatsLage(m, fremd, extraBes);
    return {
      bes: gesamtBes,
      lage: { ...lage, tage: [...lage.tage, ...extraLage.tage] },
    };
  }, [wochenAnsichtAktiv, wochenTageListe, bes, lage, m]);
  const kennzahlDaten = useMemo(() => monatsPruefstand(sitz, ym, tage, bes, ta), [sitz, ym, tage, bes, ta]);
  /* Nur die Einheiten des gewählten Standorts erscheinen im Raster. Die
     Besetzungszeilen darunter bleiben, wie sie sind — eine Dienstart ist
     eine Eigenschaft des Betriebs, nicht eines Hauses. */
  const einheiten = useMemo(() => einheitenAmStandort(m, standortId) || [], [m, standortId]); const planLand = einheiten[0] && ((standortId && standortId !== ALLE_STANDORTE) || einheiten.length === 1) ? landFuerEinheit(m, einheiten[0].id) : m.bundesland;
  /* Performance 2027: Personenanzahl, Personengruppierung je Einheit und Abwesende je Tag/Einheit
     in einem einzigen Durchlauf (O(N + A) statt O(E × 31 × N)). */
  const { personenJeEinheit, leuteJeEinheit, abwesendJeTagEinheit } = useMemo(() => {
    const von = tage[0], bis = tage[tage.length - 1];
    const pje = new Map();
    const lje = new Map();
    const aktMonat = aktiveImZeitraum(m, von, bis);
    for (let i = 0; i < aktMonat.length; i += 1) {
      const p = aktMonat[i];
      const eids = einheitenImZeitraum(p, von, bis);
      for (let j = 0; j < eids.length; j += 1) {
        const id = eids[j];
        pje.set(id, (pje.get(id) || 0) + 1);
        if (p.sichtbereich !== "fremd" && personenSichtbar(sitz, id)) {
          let l = lje.get(id);
          if (!l) { l = []; lje.set(id, l); }
          l.push(p);
        }
      }
    }
    const ate = new Map();
    const abws = Array.isArray(m.abwesenheiten) ? m.abwesenheiten : [];
    if (abws.length) {
      const personById = new Map();
      const alleP = Array.isArray(m.personen) ? m.personen : [];
      for (let i = 0; i < alleP.length; i += 1) {
        const p = alleP[i];
        if (p && !personById.has(p.id)) personById.set(p.id, p);
      }
      const gesehen = new Set();
      for (let i = 0; i < abws.length; i += 1) {
        const a = abws[i];
        if (!a || !a.von || !a.bis || a.bis < von || a.von > bis) continue;
        const p = personById.get(a.personId);
        if (!p) continue;
        const [startIdx, endIdx] = monatsIndexBereich(a, von, bis, tage.length);
        for (let ti = startIdx; ti <= endIdx; ti += 1) {
          const d = tage[ti];
          if (d < a.von || d > a.bis || !imDienst(p, d)) continue;
          const pk = `${p.id}|${d}`;
          if (gesehen.has(pk)) continue;
          gesehen.add(pk);
          const eid = einheitAm(p, d);
          if (!eid) continue;
          const key = `${eid}|${d}`;
          ate.set(key, (ate.get(key) || 0) + 1);
        }
      }
    }
    return { personenJeEinheit: pje, leuteJeEinheit: lje, abwesendJeTagEinheit: ate };
  }, [m, sitz, tage]);
  const suchbegriff = suche.trim().toLowerCase();
  const sichtbareEinheiten = useMemo(() => einheiten.map((e) => ({ e, gruppeTrifft: e.name.toLowerCase().includes(suchbegriff) }))
    .map(({ e, gruppeTrifft }) => {
      if (!personen) return { e, gruppeTrifft, leute: [] };
      const basis = leuteJeEinheit.get(e.id) || [];
      if (!suchbegriff || gruppeTrifft) return { e, gruppeTrifft, leute: basis };
      const leute = basis.filter((p) => `${p.vorname} ${p.nachname} ${p.funktion || ""}`.toLowerCase().includes(suchbegriff));
      return { e, gruppeTrifft, leute };
    })
    .filter(({ gruppeTrifft, leute }) => !suchbegriff || gruppeTrifft || leute.length),
  [einheiten, suchbegriff, personen, leuteJeEinheit]);
  const gefilterteEinheiten = useMemo(() => {
    if (!filterTeam && !filterQual) return sichtbareEinheiten;
    return sichtbareEinheiten
      .filter(({ e }) => !filterTeam || String(e.id) === filterTeam)
      .map(({ e, gruppeTrifft, leute }) => ({
        e,
        gruppeTrifft,
        leute: filterQual ? leute.filter((p) => Array.isArray(p.qualifikationen) && p.qualifikationen.some((id) => String(id) === filterQual)) : leute,
      }))
      .filter(({ gruppeTrifft, leute }) => filterQual && personen ? leute.length > 0 : !suchbegriff || gruppeTrifft || leute.length);
  }, [sichtbareEinheiten, filterTeam, filterQual, suchbegriff, personen]);
  const gesamtPersonenzeilen = useMemo(() => (personen ? gefilterteEinheiten.reduce((s, x) => s + x.leute.length, 0) : 0), [personen, gefilterteEinheiten]);
  const zeilenFenster = useListenFenster(gesamtPersonenzeilen, 60, `${ym}|${standortId}|${suche}|${personen}`);
  const gerenderteEinheiten = useMemo(() => {
    if (!personen || !zeilenFenster.hatMehr) return gefilterteEinheiten;
    let rest = zeilenFenster.zeigen;
    return gefilterteEinheiten.map((x) => {
      if (rest <= 0) return { ...x, leute: [] };
      if (x.leute.length <= rest) { rest -= x.leute.length; return x; }
      const teil = x.leute.slice(0, rest);
      rest = 0;
      return { ...x, leute: teil };
    });
  }, [personen, zeilenFenster.hatMehr, zeilenFenster.zeigen, gefilterteEinheiten]);
  // Auch eine bereits gewählte Quelle kann durch Filter, Rollen- oder Standwechsel entfallen.
  const sichtbarePerson = (daten) => {
    if (!aktiv || daten.mandantId !== m.id || !tage.includes(daten.datum)) return null;
    for (const { e, leute } of gerenderteEinheiten) {
      const p = leute.find((x) => x.id === daten.mitarbeiterId);
      if (!p || p.anonym || p.sichtbereich === "fremd" || !e.id || einheitAm(p, daten.datum) !== e.id
        || !personenSichtbar(sitz, e.id) || !darfEinheit(sitz, e.id) || schichtfolgeOffen(p, daten.datum)) continue;
      const t = personTag(arbeitsstand, p, daten.datum);
      if (t.quelle === "extern" || t.quelle === "entwurf" || t.abwesenheit
        || (t.dienstId || "-") !== daten.dienstart || (t.dienstId && !map[t.dienstId])) return null;
      return p;
    }
    return null;
  };
  const auswahlGueltig = (!tippQuelle || !!sichtbarePerson(tippQuelle))
    && (!vorschau || (!!sichtbarePerson(vorschau.quelle) && !!sichtbarePerson(vorschau.ziel)));
  useEffect(() => {
    if (!auswahlGueltig) {
      setVorschau(null);
      tippVerschiebenAbbrechen();
      setMeldung("Auswahl nicht mehr verfügbar. Bitte erneut wählen.");
    }
  }, [auswahlGueltig, tippVerschiebenAbbrechen]);
  const zellenName = (daten) => {
    const p = sichtbarePerson(daten);
    return p ? [p.vorname, p.nachname].filter(Boolean).join(" ") + " · " + fLang(daten.datum) : "";
  };
  const hatSchichtmodellWirkung = useMemo(
    () => !!(tage.length && (schichtmodellWirkungAm(tage[0], m) || schichtmodellWirkungAm(tage[tage.length - 1], m))),
    [m, tage],
  );
  const sichtbareDienstarten = useMemo(() => dienstarten.filter((da) => (!filterDienst || da.id === filterDienst)
    && (!suchbegriff || da.name.toLowerCase().includes(suchbegriff)
      || da.kurz.toLowerCase().includes(suchbegriff))), [dienstarten, filterDienst, suchbegriff]);
  const stName = standortId === ALLE_STANDORTE ? null
    : ((m.standorte || []).find((s) => s.id === standortId) || {}).name;
  const freigabe = freigabeStand(m, ym);
  const aenderungenImMonat = useMemo(
    () => zaehleAenderungenImMonat(m.aenderungen, ym), [m.aenderungen, ym]);
  const unveroeffentlichteAnzahl = freigabe ? 0 : Math.max(1, aenderungenImMonat);

  const hatNebenAktionen = darf(sitz, "plan.view.unit") || darf(sitz, "org.edit") || darf(sitz, "plan.edit.unit") || darf(sitz, "pattern.edit");
  const zeigeStunden = personen && stundenSichtbar(sitz);
  const { mb, mitPruefung, verstoesse, vorgabenOffen } = kennzahlDaten;
  const unterbesetzText = mb.mitBedarf > 0
    ? (mb.luecken > 0 ? `${mb.luecken} ${mb.luecken === 1 ? "offener Platz" : "offene Plätze"}` : "voll besetzt")
    : null;
  const subText = wochenAnsichtAktiv
    ? `${wochenKw ? `KW ${wochenKw} · ` : ""}${wochenBereich} · ${stName || m.name} · ${anzahlWort(einheiten.length, m.einheitLabel)}`
    : `${stName || m.name} · ${anzahlWort(einheiten.length, m.einheitLabel)}`;

  return (
    <div
      className={istTablet ? "mp-kompakt tmp-wurzel" : "mp-kompakt"}
      data-dichte={istTablet ? tabletDichte : undefined}
      style={istTablet ? { "--tmp-zoom": String(touch.zoom), backgroundColor: "transparent" } : undefined}
    >
      <H1 sub={subText}
        right={<div style={{ display: "flex", gap: 9, alignItems: "center", flexWrap: "wrap" }} className="noprint mp-werkzeugleiste">
          <Standortwahl m={m} wert={standortId} setWert={setStandortId} breit={180} />
          {!schmal && <div className="mk-umschalter"><Seg value={woche ? "woche" : "monat"} onChange={(v) => setWoche(v === "woche")} options={[{ id: "woche", label: "Woche" }, { id: "monat", label: "Monat" }]} /></div>}
          {darf(sitz, "plan.edit.all") && <Btn onClick={akt.oeffneAssistent}>Planungsassistent</Btn>}
          {hatNebenAktionen && (
            <div ref={aktionenRef} className="mp-aktionen" style={{ position: "relative" }}
              onKeyDown={(e) => { if (e.key === "Escape" && aktionenOffen) { e.stopPropagation(); setAktionenOffen(false); aktionenKnopfRef.current?.focus(); } }}>
              <button ref={aktionenKnopfRef} type="button" className="btn btn-plain" aria-expanded={aktionenOffen} aria-controls="mp-aktionen-panel"
                style={{ display: "inline-flex", alignItems: "center", cursor: "pointer", whiteSpace: "nowrap" }}
                onClick={() => setAktionenOffen((v) => !v)}>
                Weitere Aktionen
              </button>
              {aktionenOffen && (
                <div id="mp-aktionen-panel" role="group" aria-label="Weitere Aktionen" className="karte" style={{
                  position: "absolute", right: 0, top: "100%", marginTop: 4, zIndex: 25,
                  display: "flex", flexDirection: "column", gap: 4, padding: 6, minWidth: 172,
                }}>
                  {darf(sitz, "plan.view.unit") && <Btn onClick={() => { setAktionenOffen(false); akt.aushangPDF(ym, sitz.person.bereich !== "ALLE"
                    ? sitz.person.bereich : (einheiten.find((x) => !x.pool) || {}).id); }}>Aushang</Btn>}
                  {/* ANW-T03-9: derselbe Export wie unter Betrieb → „Monatsplan als CSV“, mit demselben Recht (org.edit). */}
                  {darf(sitz, "org.edit") && <Btn onClick={() => { setAktionenOffen(false); akt.exportCSV(); }}>Plan als CSV</Btn>}
                  {darf(sitz, "plan.edit.unit") && <Btn onClick={() => { setAktionenOffen(false); akt.oeffneMehrfach(); }}>Mehrfach ändern</Btn>}
                  {darf(sitz, "pattern.edit") && <Btn onClick={() => { setAktionenOffen(false); akt.oeffneWizard(); }}>Einrichtung</Btn>}
                </div>
              )}
            </div>
          )}
          <Zeitwahl onZurueck={() => shift(-1)} onHeute={geheZuHeute} onWeiter={() => shift(1)} />{!entwurfAktiv(m) && <FreigabeKnopf sitz={sitz} ym={ym} akt={akt} />}</div>}>{MON[mo - 1]} {y}</H1>
      <RegelsperreHinweis m={m} oeffneTag={oeffneTag} />
      <div className="mp-status-zeile" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <details className="mp-details" open={entwurfAktiv(m)}>
            <summary className="mp-details-kopf noprint">
              <span className="mp-details-titel">Kennzahlen, Freigabe &amp; Standorte</span>
              <span className="mp-details-meta" style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <Pill size="sm" tone={freigabe ? "ok" : "warn"}>{freigabe ? `Freigegeben · Stand ${freigabe.stand}` : "Entwurf"}</Pill>
                {mitPruefung && verstoesse > 0 && (
                  <Pill size="sm" tone="danger">{verstoesse} {verstoesse === 1 ? "Verstoß" : "Verstöße"}</Pill>
                )}
                {mitPruefung && verstoesse === 0 && vorgabenOffen && (
                  <Pill size="sm" tone="warn">Prüfung unvollständig</Pill>
                )}
                {unterbesetzText && (
                  <Pill size="sm" tone={mb.luecken > 0 ? "warn" : "ok"}>{unterbesetzText}</Pill>
                )}
                {stName && <span>{stName}</span>}
              </span>
            </summary>
            <div className="mp-details-inhalt">
              <Monatskennzahlen sitz={sitz} ym={ym} tage={tage} bes={bes} ta={ta} daten={kennzahlDaten} />
              <Freigabeleiste sitz={sitz} ym={ym} akt={akt} ohneKnopf />{entwurf}
              {standortId === ALLE_STANDORTE && (
                <Standortleiste m={m} wert={standortId} setWert={setStandortId} />)}
            </div>
          </details>
        </div>
        <div ref={hilfeRef} className="mp-kurzhilfe noprint" style={{ flexShrink: 0, position: "relative" }}
          onKeyDown={(e) => { if (e.key === "Escape" && hilfeOffen) { e.stopPropagation(); setHilfeOffen(false); hilfeKnopfRef.current?.focus(); } }}>
          <button ref={hilfeKnopfRef} type="button" className="mp-details-kopf" aria-expanded={hilfeOffen} aria-controls="mp-kurzhilfe-panel"
            style={{ whiteSpace: "nowrap" }} onClick={() => setHilfeOffen((v) => !v)}>
            Tastaturkürzel
          </button>
          {hilfeOffen && (
            <div id="mp-kurzhilfe-panel" role="region" aria-label="Tastaturkürzel im Monatsplan" className="karte" style={{
              position: "absolute", right: 0, top: "100%", marginTop: 4, zIndex: 25,
              padding: "8px 12px", minWidth: 260, fontSize: 12.5, color: C.dim,
            }}>
              <div><strong>Pfeiltasten:</strong> Zelle wechseln</div>
              <div><strong>Pos1 / Ende:</strong> Zeilenanfang / -ende</div>
              <div><strong>Bild auf / ab:</strong> Spaltenanfang / -ende</div>
              <div><strong>Eingabe / Leertaste:</strong> Tag öffnen</div>
            </div>
          )}
        </div>
      </div>
      {/* Referenz 08: das Planraster steht direkt unter Kennzahlen und Freigabestand, über der Falz; Tagesfazit und die
          Planer-Flächen (W4) folgen darunter. Auf dem Telefon tritt die Liste an die Stelle des Rasters — eine eigene Form,
          am Rechner wählbar über „Woche“. Team-Auslastung steht als Kachel oben (monatskopf.jsx). */}
      {schmal || woche ? <Wochenliste sitz={sitz} ym={ym} oeffneTag={oeffneTag} bes={wochenDaten.bes} lage={wochenDaten.lage} stufe={!schmal} wochenAnker={wochenAnker} onWochenAnkerChange={setzeWochenAnker} onHeute={geheZuHeute} heuteSignal={heuteSignal} standortId={standortId} /> : <>
      {/* Crystal 1.5: PlanGlas legt die Filterleiste in die Stufe über der Karte; das Raster bleibt (Tastaturgitter). */}
      {darfVerschieben && (
        <div className="noprint" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, marginBottom: 8 }}>
          {!aktiv && <Btn disabled={gesperrt} onClick={() => { setPersonen(true); setModus(true); setMeldung(""); }}>
            Dienst verschieben</Btn>}
          <span role="status">
            {gesperrt ? "Speicherung läuft …" : meldung || (aktiv && auswahlGueltig && (
              vorschau ? <>{map[vorschau.quelle.dienstart]?.name} · {zellenName(vorschau.quelle)} → {zellenName(vorschau.ziel)}</>
                : touch.tippQuelle ? <>{zellenName(touch.tippQuelle)} · Freies Feld wählen.</>
                  : "Dienst antippen oder gedrückt halten und auf ein freies Feld ziehen."))}
          </span>
          {aktiv && entwurfAktiv(m) && <span>Personenzeilen mit Entwurfsstand</span>}
          {aktiv && auswahlGueltig && vorschau && <Btn disabled={gesperrt} onClick={() => {
            if (sperre.current || !auswahlGueltig) return;
            void verschiebeRef.current(vorschau.quelle, vorschau.ziel, verlaufsKontext, touch.planAenderungBuchen);
          }}>Verschiebung bestätigen</Btn>}
          {aktiv && <Btn disabled={gesperrt} onClick={abbrechen}>{vorschau || touch.tippQuelle ? "Abbrechen" : "Beenden"}</Btn>}
        </div>
      )}
      <PlanGlas filter={<Filterleiste suche={suche} setSuche={setSuche} platzhalter={personen ? `${m.einheitLabel}, Person oder Dienstart …` : `${m.einheitLabel} oder Dienstart …`}
        rechts={<>
          <Sel value={filterDienst} aria-label="Nach Dienstart filtern"
            onChange={(ev) => setFilterDienst(ev.target.value)} style={{ minWidth: 150 }}>
            <option value="">alle Dienstarten</option>
            {dienstarten.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Sel>
          <label style={{ display: "flex", alignItems: "center", gap: 9, cursor: "pointer" }}>
            <Schalter an={nurKnapp} label="nur knappe Tage" onChange={() => setNurKnapp(!nurKnapp)} />
            <span style={{ fontSize: 13, color: C.dim }}>nur knappe Tage</span></label>
          <label style={{ display: "flex", alignItems: "center", gap: 9, cursor: "pointer" }}>
            <Schalter an={personen} label="Personen zeigen" onChange={() => {
              if (personen) setFilterQual("");
              setPersonen(!personen);
            }} />
            <span style={{ fontSize: 13, color: C.dim }}>Personen zeigen</span></label>
          <Btn size="sm" kind="quiet" onClick={() => { setSuche(""); setFilterDienst(""); setNurKnapp(false); setFilterQual(""); setFilterTeam(""); }}>
            Zurücksetzen</Btn>
        </>} />}>
      <Card className="mk-raster">
        <Scrollbereich label="Monatsplan, Tabelle mit allen Tagen des Monats">
        <table role="grid" aria-label="Monatsplan — mit den Pfeiltasten bewegen, Eingabetaste öffnet den Tag"
          style={{ borderCollapse: "collapse", width: "100%", minWidth: 1040 }}>
          <thead>
            {/* Eine Zeile, die den ganzen Monat beantwortet: Höhe des Strichs
                ist die Dringlichkeit. Wer nur hier hinsieht, weiß Bescheid. */}
            <tr className="noprint">
              <th style={{ position: "sticky", left: 0, zIndex: 2, background: "var(--c15-plan-fix, var(--v4-flaeche))", textAlign: "left",
                padding: "10px 20px 4px", minWidth: 160 }}><Lab>Aufmerksamkeit</Lab></th>
              {tage.map((d) => { const t = lageMap.get(d);
                return (<th key={d}
                  {...zelleBedienbar(() => oeffneTag(d),
                    `Aufmerksamkeit · ${fLang(d)}${t ? ` · ${t.text}` : " · unauffällig"}`, d === tage[0])}
                  style={{ padding: "10px 0 4px", cursor: "pointer", verticalAlign: "bottom" }}>
                  <div style={{ display: "flex", justifyContent: "center", alignItems: "flex-end", height: 18 }}>
                    <span className="c15-aufm-balken" data-stufe={t ? String(t.stufe) : "0"} style={{ width: "58%", borderRadius: 2,
                      height: t ? (t.stufe === 2 ? 16 : 9) : 3,
                      background: t ? (t.stufe === 2 ? C.danger : C.warn) : C.line,
                      opacity: t ? 1 : .55 }} /></div></th>); })}
              {zeigeStunden && <th style={{ padding: "10px 14px 4px" }} />}
            </tr>
            <tr>
            <th style={{ position: "sticky", left: 0, zIndex: 2, background: "var(--c15-plan-fix, var(--v4-flaeche))", textAlign: "left",
              padding: "15px 20px", borderBottom: `1px solid ${C.lineSoft}`, minWidth: 160 }}><Lab>{m.einheitLabel}</Lab></th>
            {tage.map((d) => { const fei = feiertag(d, planLand), we = dow(d) >= 5;
              const eng = Object.values(bes[d]).some((x) => x.status !== "ok");
              const blass = nurKnapp && !eng;
              return (<th key={d}
                {...zelleBedienbar(() => oeffneTag(d), kopfName(d, fei, eng))}
                style={{ padding: "9px 0 8px", borderBottom: `1px solid ${C.lineSoft}`, minWidth: 33, cursor: "pointer",
                  opacity: blass ? .3 : 1,
                  /* Nur noch der Kalender: Wochenende und Feiertag teilen sich
                     denselben stillen Ton. Vorher trug ein Feiertag C.dangerLight
                     — dieselbe Farbe wie eine Unterbesetzung, was beides
                     ununterscheidbar machte. */
                  background: d === d0 ? C.accentLight : (fei || we) ? C.flaecheStill : "transparent",
                  boxShadow: d === d0 ? `inset 0 -2px 0 ${C.accent}` : "none" }}>
                <div style={{ fontSize: 10.5, color: fei ? C.warn : we ? C.dim : C.dimmer, fontWeight: fei ? 700 : 500 }}>{fei ? "Fei" : DOW[dow(d)]}</div>
                {/* WP-40: unsichtbares Leerzeichen, damit der Kopf „So 01“ liest und nicht „So01“ (WCAG 2.5.3). */}
                {" "}<div style={{ fontSize: 13, color: d === d0 ? C.accent : C.text, fontWeight: d === d0 ? 700 : 500, ...NUM }}>{pad(pISO(d).getDate())}</div>
              </th>); })}
            {zeigeStunden && <th scope="col" style={{ padding: "9px 14px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right" }}><Lab>Std.</Lab></th>}
          </tr></thead>
          <tbody>
            {gefilterteEinheiten.length === 0 && (filterQual || sichtbareDienstarten.length === 0) && (
              <tr><td colSpan={tage.length + 1 + (zeigeStunden ? 1 : 0)}>
                <Leer titel={filterQual ? "Keine passenden Personen" : "Keine Einträge"}
                  text={filterQual ? "Keine sichtbare Person entspricht diesen Filtern. Die Besetzung zeigt weiterhin den gesamten Betrieb." : "Mit diesem Filter wurden keine Einträge gefunden."} />
              </td></tr>)}
            {gerenderteEinheiten.map(({ e, leute }) => (<Fragment key={e.id}>
              <tr className="row">
                <td style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--c15-plan-fix, var(--v4-flaeche))", padding: "11px 20px",
                  borderBottom: `1px solid ${C.lineSoft}` }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ width: 8, height: 8, borderRadius: "var(--v4-r-pille)", background: lesbar(e.farbe, 3), flexShrink: 0 }} />
                    <div><div style={{ fontSize: 14, fontWeight: 500 }}>{e.name}</div>
                      <div style={{ fontSize: 11.5, color: C.dimmer, ...NUM }}>
                        {personenJeEinheit.get(e.id) || 0} Pers. · Versatz {e.versatz}</div>
                      {/* IMP-6 Planwirkung (Vorgabe aus): die Zeile ist die Folge der Einheit (Betriebsmodell); bei AN nennt ein
                          Hinweis die Zahl der Personen mit eigenem Modell. AUS: nichts (Markup wie bisher). */}
                      {hatSchichtmodellWirkung && (() => { const t = schichtmodellHinweis(abweichendVomBetriebsmodell(m, e.id, tage));
                        return t && <div style={{ fontSize: 11.5, color: C.warn, maxWidth: 240, whiteSpace: "normal" }}>{t}</div>; })()}</div>
                  </div></td>
                {tage.map((d) => {
                  const da = map[einheitDienst(m, e.id, d)];
                  const fehlt = abwesendJeTagEinheit.get(`${e.id}|${d}`) || 0;
                  return (<td key={d}
                    {...zelleBedienbar(() => oeffneTag(d),
                      `${da ? `${da.kurz}${fehlt > 0 ? ` ${fehlt} ab` : ""} · ` : ""}${fLang(d)} · ${e.name}${da ? ` · ${da.name}` : " · frei"}${fehlt > 0 ? ` · ${fehlt} abwesend` : ""}`)}
                    style={{ padding: "6px 2px", textAlign: "center",
                    borderBottom: `1px solid ${C.lineSoft}`, cursor: "pointer",
                    background: d === d0 ? C.accentLight
                      : (dow(d) >= 5 || feiertag(d, landFuerEinheit(m, e.id))) ? C.flaecheStill : "transparent" }}>
                    {/* Vorher stand hier „−2". Das liest sich wie eine
                        Unterbesetzung, gemeint sind aber Abwesende — und ob
                        der Dienst dadurch unterbesetzt ist, sagen erst die
                        Besetzungszeilen weiter unten. */}
                    <Planzelle da={da} unten={fehlt > 0 ? `${fehlt} ab` : null} aktiv={d === d0} />
                  </td>); })}
                {zeigeStunden && <td style={{ borderBottom: `1px solid ${C.lineSoft}` }} />}
              </tr>
              <Personenzeilen m={arbeitsstand} zellenAktion={zellenAktion} e={e} personen={leute} tage={tage} map={map} d0={d0} oeffneTag={oeffneTag} ym={ym}
                stunden={zeigeStunden} /></Fragment>))}
            {sichtbareDienstarten.map((da, i) => (
              <tr key={da.id}>
                <td style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--c15-plan-fix, var(--v4-flaeche))", padding: "9px 20px",
                  borderTop: i === 0 ? `2px solid ${C.line}` : `1px solid ${C.lineSoft}` }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}><SchichtChip da={da} size={21} />
                    {/* Referenz 08: Zeile „Besetzung Spät“ unter den Einheiten — hier je Dienstart, mit Zahl und Füllstand
                        je Tag (der Zustand steht in Zahl und Balken, nicht in der Fläche). */}
                    <div><div style={{ fontSize: 12.5 }}>
                      <span className="mk-besetzung">Besetzung</span> {da.name}</div>
                      <div style={{ fontSize: 11, color: C.dimmer }}>{da.ort}</div></div></div></td>
                {tage.map((d) => { const b = (bes[d] || {})[da.id];
                  if (!b) return <td key={d} />;
                  const col = b.status === "ok" || b.status === "offen" ? C.dim : b.status === "warn" ? C.warn : C.danger;   // W79 F7: „offen“ grau
                  const anteil = b.bedarfOffen === true ? 0 : Math.min(100, Math.round((b.anzahl / Math.max(1, b.soll)) * 100));
                  const kalender = dow(d) >= 5 || feiertag(d, planLand);
                  return (<td key={d}
                    {...zelleBedienbar(() => oeffneTag(d),
                      `${b.anzahl}/${sollAnzeige(b)} · ${fLang(d)} · ${da.name} · ${besetztText(b)}${b.qualFehlt ? " · Fachkraftquote nicht erfüllt" : ""}`)}
                    style={{ textAlign: "center", padding: "5px 1px", cursor: "pointer",
                      /* Fläche trägt den Kalender, nicht den Zustand. Der
                         Zustand steht in Zahl und Füllstand — „3/4" sagt, wie
                         weit es fehlt, eine rote Fläche sagt nur, dass etwas
                         fehlt. */
                      background: d === d0 ? C.accentLight : kalender ? C.flaecheStill : "transparent",
                      borderTop: i === 0 ? `2px solid ${C.line}` : `1px solid ${C.lineSoft}` }}>
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                      <div style={{ fontSize: 11.5, lineHeight: 1.1, ...NUM }}>
                        <span style={{ color: col, fontWeight: b.status === "ok" ? 500 : 700 }}>{b.anzahl}</span>
                        <span style={{ color: C.dimmer, fontSize: 9.5 }} {...(b.bedarfOffen ? { title: BEDARF_OFFEN_TEXT } : {})}>/{sollAnzeige(b)}</span></div>
                      <div style={{ width: "72%", height: 3, borderRadius: "var(--v4-r-pille)", background: C.lineSoft, overflow: "hidden" }}>
                        <div style={{ width: `${anteil}%`, height: "100%",
                          background: b.status === "offen" ? C.dim : b.status === "ok" ? C.ok : b.status === "warn" ? C.warn : C.danger }} /></div>
                      {b.qualFehlt && <div title="Fachkraftquote nicht erfüllt"
                        style={{ width: 5, height: 5, borderRadius: "var(--v4-r-pille)", background: C.danger }} />}
                    </div></td>); })}
                {zeigeStunden && <td style={{ borderTop: i === 0 ? `2px solid ${C.line}` : `1px solid ${C.lineSoft}` }} />}
              </tr>))}
          </tbody>
        </table>
        </Scrollbereich>
        {personen && <ListenFensterLeiste fenster={zeilenFenster} gesamt={gesamtPersonenzeilen} schwelle={60} einheit="Personen" />}
      </Card></PlanGlas>
      <div style={{ display: "flex", gap: 22, flexWrap: "wrap", marginTop: 18 }}>
        {dienstarten.map((d) => (
          <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <SchichtChip da={d} size={21} />
            <span style={{ fontSize: 13, color: C.dim, ...NUM }}>{d.name} · {dienstZeiten(d)} · {n1(dauer(d))} h</span>
          </div>))}
      </div>
      </>}
      <Tagesfazit lage={lage} onTag={oeffneTag} />
      <Anheftungen m={m} ym={ym} sitz={sitz} akt={akt} />
      <PlanerVerteilung m={m} ym={ym} sitz={sitz} />
      {/* V4.0-Schnitt (2026-11-29): ohne Freigabe des Planers (PLANER_AN) keine Planvorschlag-Fläche. Anheftungen und Verteilung
          bleiben: Anheftungen wirken auf die Ersatzsuche (einsatz.mjs), die Verteilung zeigt nur eine aktive Vorgabe (WP-I5). */}
      <PlanungsreifeKarte sitz={sitz} ym={ym} gehZu={gehZu} nurBeiLuecken aktuelleAnsicht="plan" />
      {PLANER_AN && <PlanerVorschlag m={m} ym={ym} sitz={sitz} akt={akt} />}
      {PLANER_AN && <PlanerVerbessern m={m} ym={ym} sitz={sitz} akt={akt} />}<PlanGutachten ym={ym} sitz={sitz} oeffneTag={oeffneTag} />
      {istTablet && (
        <TabletMonatsplanWerkzeugleiste
          wocheModus={wochenAnsichtAktiv}
          monatLabel={wochenAnsichtAktiv ? wochenBereich : `${MON[mo - 1]} ${y}`}
          onVorherigerMonat={() => (wochenAnsichtAktiv ? wocheVerschieben(-1) : shift(-1))}
          onNaechsterMonat={() => (wochenAnsichtAktiv ? wocheVerschieben(1) : shift(1))}
          onHeute={geheZuHeute}
          zoom={touch.zoom}
          zoomMin={touch.zoomMin}
          zoomMax={touch.zoomMax}
          onZoomVerkleinern={touch.zoomVerkleinern}
          onZoomVergroessern={touch.zoomVergroessern}
          onZoomZuruecksetzen={touch.zoomZuruecksetzen}
          dichte={tabletDichte}
          onDichteChange={setTabletDichte}
          suche={suche}
          onSucheChange={(wert) => {
            if (wert.trim()) setPersonen(true);
            setSuche(wert);
          }}
          filter={{
            standort: standortId === ALLE_STANDORTE ? "" : standortId,
            qualifikation: filterQual,
            team: filterTeam,
            nurLuecken: nurKnapp,
          }}
          onFilterChange={(f) => {
            if (f.qualifikation && !wochenAnsichtAktiv) setPersonen(true);
            setStandortId(f.standort || ALLE_STANDORTE);
            setFilterQual(f.qualifikation || "");
            setFilterTeam(f.team || "");
            setNurKnapp(Boolean(f.nurLuecken));
          }}
          onFilterZuruecksetzen={() => {
            setStandortId(ALLE_STANDORTE);
            if (wochenAnsichtAktiv) return;
            setSuche("");
            setFilterQual("");
            setFilterTeam("");
            setNurKnapp(false);
            setFilterDienst("");
          }}
          standorte={m.standorte || []}
          qualifikationen={m.qualifikationen || []}
          teams={einheiten}
          unveroeffentlichteAnzahl={unveroeffentlichteAnzahl}
          onPlanFreigeben={() => { if (akt && typeof akt.freigeben === "function") akt.freigeben(ym); }}
          freigabeErlaubt={darf(sitz, "plan.publish") && !entwurfAktiv(m)}
          zeigeFreigabeKnopf={false}
          kannUndo={!gesperrt && !vorschau && !touch.tippQuelle && touch.kannUndo}
          kannRedo={!gesperrt && !vorschau && !touch.tippQuelle && touch.kannRedo}
          undoTitel={touch.undoTitel}
          redoTitel={touch.redoTitel}
          onUndo={() => { if (!sperre.current && !vorschau && !touch.tippQuelle) touch.undo(); }}
          onRedo={() => { if (!sperre.current && !vorschau && !touch.tippQuelle) touch.redo(); }}
          auswahlAnzahl={touch.auswahlAnzahl}
          onAuswahlLeeren={touch.auswahlLeeren}
        />
      )}
    </div>);
}
