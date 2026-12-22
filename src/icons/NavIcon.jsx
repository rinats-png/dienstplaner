/* ==========================================================================
   NavIcon — Semantische Icons für Haupt- und Unternavigation (§ 5)

   Standardgröße Hauptnavigation: 22 px, Strichstärke 1.7 (Outline).
   ========================================================================== */
import { CentricIcon } from "./CentricIcon.jsx";
import { HAUPTNAV_ICONS } from "./register.js";

/**
 * @param {object} props
 * @param {string} props.bereich Kennung (heute, planung, anliegen, team, auswertung, verwaltung, betreiber, abmelden) oder Icon-Name
 * @param {number} [props.size=22]
 * @param {number} [props.strokeWidth=1.7]
 * @param {string} [props.className]
 * @param {object} [props.style]
 */
export function NavIcon({
  bereich,
  size = 22,
  strokeWidth = 1.7,
  className,
  style,
}) {
  const name = HAUPTNAV_ICONS[bereich] || bereich || "layout-grid";
  return (
    <CentricIcon
      name={name}
      size={size}
      strokeWidth={strokeWidth}
      className={className}
      style={style}
    />
  );
}

export default NavIcon;
