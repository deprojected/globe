import { ILayerSettings, TLayerKey } from "./types/ILayerSettings";
import { usePanelCollapsed } from "../utils/usePanelCollapsed";
import { COLLAPSED_PANEL_STYLE } from "./collapsedPanelStyle";
import { FONT_FAMILY } from "../utils/FontUtil";

const LAYER_LABELS: { key: TLayerKey, label: string }[] = [
    { key: 'borders', label: 'countries' },
    { key: 'graticule', label: 'graticule' },
    { key: 'terminator', label: 'terminator' },
];

export interface ITableOfContentProps {
    layers: ILayerSettings;
    onChange: (layers: ILayerSettings) => void;
}

const panelStyle: React.CSSProperties = {
    position: 'absolute',
    top: '12px',
    left: '12px',
    minWidth: '180px',
    padding: '8px 10px',
    backgroundColor: 'rgba(30, 30, 28, 0.85)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '4px',
    color: '#e6e6e6',
    fontFamily: FONT_FAMILY,
    fontSize: '11px',
    lineHeight: '17px',
    userSelect: 'none',
    zIndex: 10,
    boxSizing: 'border-box',
};
const rowStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    minHeight: '22px',
};
const buttonStyle: React.CSSProperties = {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    borderRadius: '2px',
    color: '#e6e6e6',
    fontFamily: 'inherit',
    fontSize: '11px',
    padding: '1px 6px',
    cursor: 'pointer',
};

/**
 * table of content, toggles the visibility of scene layers
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function TableOfContentComponent(props: ITableOfContentProps) {

    const { layers, onChange } = props;

    const [collapsed, setCollapsed] = usePanelCollapsed('toc');

    if (collapsed) {
        return (
            <div style={{ ...panelStyle, ...COLLAPSED_PANEL_STYLE }}>
                <button style={buttonStyle} onClick={() => setCollapsed(false)}>table of content ▾</button>
            </div>
        );
    }

    return (
        <div style={panelStyle}>
            <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
                <span>table of content</span>
                <button style={buttonStyle} onClick={() => setCollapsed(true)} title="collapse">▴</button>
            </div>
            {LAYER_LABELS.map(({ key, label }) => (
                <label key={key} style={{ ...rowStyle, cursor: 'pointer' }}>
                    <input
                        type="checkbox"
                        style={{ accentColor: '#e6c84a', margin: 0, cursor: 'pointer' }}
                        checked={layers[key]}
                        onChange={e => onChange({ ...layers, [key]: e.target.checked })}
                    />
                    <span style={{ opacity: layers[key] ? 1 : 0.6 }}>{label}</span>
                </label>
            ))}
        </div>
    );

}

export default TableOfContentComponent;
