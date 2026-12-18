/* Crystal 1.5 — dünne React-Bausteine über crystal.css (Paket „Designsystem“, Stufe d).
   Die Bausteine setzen nur Klassen und data-Attribute; Farbe, Verlauf und Schatten kommen aus den Variablen der Palette
   (--c15-…, --v4-…), beide Paletten (hell = Crystal Light, dunkel = Midnight Amber) laufen durch dieselbe Regel.
   Rückfälle: ohne backdrop-filter, bei reduzierter Transparenz, im Modus Erhöhter Kontrast und bei forced-colors ist die
   Fläche opak (crystal.css, V4_MODI). Die Lage der Reflexe ist deterministisch (reflexNr über den Schlüssel).

   Gebrauch:
     <Hintergrund>                       feststehender Seitenhintergrund (einmal je Seite, hinter dem Glas)
       <Glas schluessel="start-woche">…  Glasfläche, stufe="leicht" | "normal" | "stark" (viel Text: "stark")
       <Kopf>…                           Kopf- und Tableiste
       <Knopf onClick=…>Speichern        Akzentknopf (type="button")
       <Titel>, <Zahl>                   Typografie (enge Laufweite, tabellarische Ziffern)
   Lesbarkeit zuerst: Text liegt auf "normal" oder "stark"; "leicht" ist für dekorative Flächen mit wenig Text. */
import { createElement } from "react";
import "./crystal.css";
import { reflexNr } from "./reflex.js";

const STUFEN = { leicht: " c15-glas--leicht", normal: "", stark: " c15-glas--stark" };
const verbinden = (...teile) => teile.filter(Boolean).join(" ");

/** Glasfläche. `als`: Element oder Komponente (Standard div), `stufe`, `schluessel` (legt die Reflexlage fest; ohne Schlüssel Lage 1). */
export function Glas({ als = "div", stufe = "normal", schluessel, className, children, ...rest }) {
  const stufenKlasse = STUFEN[stufe] ?? "";
  return createElement(als, {
    ...rest,
    className: verbinden(`c15-glas${stufenKlasse}`, className),
    "data-c15-reflex": reflexNr(schluessel),
  }, children);
}

/** Feststehender Seitenhintergrund (Grund hinter dem Glas). */
export function Hintergrund({ als = "div", className, children, ...rest }) {
  return createElement(als, { ...rest, className: verbinden("c15-hintergrund", className) }, children);
}

/** Kopf- und Tableiste. */
export function Kopf({ als = "header", className, children, ...rest }) {
  return createElement(als, { ...rest, className: verbinden("c15-kopf", className) }, children);
}

/** Akzentknopf; `type` ist "button", solange nichts anderes angegeben ist (kein versehentliches Absenden). */
export function Knopf({ type = "button", className, children, ...rest }) {
  return createElement("button", { ...rest, type, className: verbinden("c15-knopf", className) }, children);
}

/** Überschrift mit enger Laufweite (Standard h2). */
export function Titel({ als = "h2", className, children, ...rest }) {
  return createElement(als, { ...rest, className: verbinden("c15-titel", className) }, children);
}

/** Zahl mit tabellarischen Ziffern (Standard span). */
export function Zahl({ als = "span", className, children, ...rest }) {
  return createElement(als, { ...rest, className: verbinden("c15-zahl", className) }, children);
}
