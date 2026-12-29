import { ReactNode } from "react";
import { TSnapKind } from "../utils/SnapUtil";
import { ACCENT } from "./panelStyles";

/**
 * a shape per kind, as drawing programs have them: a circle on a point, a square on a vertex, a cross on a crossing, a triangle on an edge
 */
const SHAPES: Record<TSnapKind, ReactNode> = {
    point: <circle cx="10" cy="10" r="7" />,
    vertex: <rect x="4" y="4" width="12" height="12" />,
    crossing: <path d="M4 4 16 16M16 4 4 16" />,
    edge: <path d="M10 3.5 17 16H3Z" />,
};

/**
 * marks the place a click would snap to while drawing (see SnapUtil)
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 29.12.2026
 */
function SnapMarkerComponent(props: { kind: TSnapKind, x: number, y: number }) {
    const { kind, x, y } = props;
    return (
        <svg data-snap={kind} viewBox="0 0 20 20" aria-hidden="true" style={{ position: 'fixed', left: x - 10, top: y - 10, width: 20, height: 20, fill: 'none', pointerEvents: 'none', zIndex: 9 }}>
            {/* a dark rim, for bright ground */}
            <g stroke="rgba(0, 0, 0, 0.7)" strokeWidth="4">{SHAPES[kind]}</g>
            <g stroke={ACCENT} strokeWidth="2">{SHAPES[kind]}</g>
        </svg>
    );
}

export default SnapMarkerComponent;
