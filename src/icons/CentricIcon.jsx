/* ==========================================================================
   CentricIcon — Zentraler Wrapper für Tabler Icons Outline (MIT, lokal)

   - Farbe immer currentColor (keine harten Hex-Werte)
   - Dekorative Icons erhalten aria-hidden="true" und focusable="false"
   - Keine externen Requests, keine CDNs, keine Icon-Fonts
   ========================================================================== */
import { TABLER_KOMPONENTEN } from "./tabler-map.js";
import { CENTRIC_ICON_REGISTER, ICON_ALIAS, tablerNameAufloesen } from "./register.js";

/**
 * Rendert ein einheitliches Tabler Outline Icon aus dem CENTRIC_ICON_REGISTER.
 * @param {object} props
 * @param {string} props.name Kanonischer Name, Tabler-Kebab-Name oder Legacy-Name
 * @param {number} [props.size] Kantenlänge in px (Standard aus Register oder 18)
 * @param {number} [props.strokeWidth] Strichstärke (Standard 1.7)
 * @param {string} [props.label] Optionaler barrierefreier Name (ohne label: aria-hidden)
 * @param {string} [props.className]
 * @param {object} [props.style]
 */
export function CentricIcon({
  name,
  size,
  strokeWidth,
  label,
  className,
  style,
  ...rest
}) {
  const aliasZiel = ICON_ALIAS[name] || name;
  const eintrag = CENTRIC_ICON_REGISTER[aliasZiel];
  const tablerKey = tablerNameAufloesen(name) || (Object.hasOwn(TABLER_KOMPONENTEN, aliasZiel) ? aliasZiel : null);
  const Komponente = tablerKey ? TABLER_KOMPONENTEN[tablerKey] : null;
  if (!Komponente) return null;

  const endGroesse = size ?? eintrag?.groesse ?? 18;
  const endStrich = strokeWidth ?? eintrag?.strich ?? 1.7;
  const dekorativ = !label;

  return (
    <Komponente
      size={endGroesse}
      stroke={endStrich}
      color="currentColor"
      aria-hidden={dekorativ ? "true" : undefined}
      aria-label={dekorativ ? undefined : label}
      role={dekorativ ? undefined : "img"}
      focusable="false"
      className={className}
      style={{ display: "block", flexShrink: 0, ...style }}
      {...rest}
    />
  );
}

export default CentricIcon;
