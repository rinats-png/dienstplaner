/* ==========================================================================
   IconButton — Barrierefreier Icon-Knopf (WCAG 2.2 AA, Touch >= 44×44 px)

   Erzwingt aria-label und rendert ausschließlich ein CentricIcon mit Tooltip.
   ========================================================================== */
import { CentricIcon } from "./CentricIcon.jsx";

/**
 * @param {object} props
 * @param {string} props.icon Name aus CENTRIC_ICON_REGISTER
 * @param {string} props.label Pflicht-Beschriftung (aria-label + title Fallback)
 * @param {number} [props.size=20]
 * @param {number} [props.strokeWidth=1.7]
 * @param {string} [props.title]
 * @param {string} [props.className]
 * @param {object} [props.style]
 */
export function IconButton({
  icon,
  label,
  size = 20,
  strokeWidth = 1.7,
  title,
  className = "ikn",
  style,
  type = "button",
  ...rest
}) {
  return (
    <button
      type={type}
      className={className}
      aria-label={label}
      title={title ?? label}
      style={{ minWidth: 44, minHeight: 44, ...style }}
      {...rest}
    >
      <CentricIcon name={icon} size={size} strokeWidth={strokeWidth} />
    </button>
  );
}

export default IconButton;
