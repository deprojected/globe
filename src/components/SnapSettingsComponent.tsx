import { Box } from "@mui/material";
import { SnapUtil, TSnapKind, TSnapSettings } from "../utils/SnapUtil";
import { PaneSection, PaneToggleChip } from "./PaneUi";

const SNAPS: Record<TSnapKind, { label: string, title: string }> = {
    point: { label: 'points', title: 'snap to points, i.e. cities' },
    vertex: { label: 'vertices', title: 'snap to the vertices of lines and outlines' },
    crossing: { label: 'crossings', title: 'snap to where two lines or outlines cross, i.e. on the graticule' },
    edge: { label: 'lines', title: 'snap to the closest place along a line or an outline, where there is nothing else to snap to' },
};

/**
 * the section of the content tab with what the places clicked on the globe snap to, for labels, great circles, triangles, drawings and what is printed on the ground alike
 *
 * @author deprojected
 * @since 29.12.2026
 */
function SnapSettingsComponent(props: { snap: TSnapSettings, onChange: (snap: TSnapSettings) => void }) {
    const { snap, onChange } = props;
    return (
        <Box role="group" aria-label="snap to">
            <PaneSection title="snap to" />
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {SnapUtil.KINDS.map(kind => (
                    <PaneToggleChip key={kind} on={snap[kind]} label={SNAPS[kind].label} title={`${SNAPS[kind].title}, while a label, great circle, triangle, drawing, the scale bar, the key of the tints or the compass rose is placed; hold shift to place freely`} onToggle={() => onChange({ ...snap, [kind]: !snap[kind] })} />
                ))}
            </Box>
        </Box>
    );
}

export default SnapSettingsComponent;
