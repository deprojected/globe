import { FONT_FAMILY } from "../utils/FontUtil";

export interface IToolbarProps {
    captureFrameVisible: boolean;
    /**
     * true while a keyframe sequence renders, screenshot and capture frame are not available then
     */
    renderActive: boolean;
    onScreenshot: () => void;
    onToggleCaptureFrame: () => void;
    onOpenHelp: () => void;
}

const ACCENT = '#e6c84a';

const barStyle: React.CSSProperties = {
    position: 'absolute',
    bottom: '12px',
    right: '12px',
    display: 'flex',
    gap: '4px',
    padding: '4px',
    backgroundColor: 'rgba(30, 30, 28, 0.85)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '4px',
    fontFamily: FONT_FAMILY,
    fontSize: '11px',
    userSelect: 'none',
    zIndex: 10,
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
    height: '20px', // as the inputs and buttons of the panels
    boxSizing: 'border-box',
};
const pressedStyle: React.CSSProperties = {
    ...buttonStyle,
    borderColor: ACCENT,
    color: ACCENT,
};

/**
 * buttons for the actions that otherwise only have a keyboard shortcut (screenshot, capture frame) and for the help
 * keeps them usable on touch devices and makes them discoverable
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function ToolbarComponent(props: IToolbarProps) {

    const { captureFrameVisible, renderActive, onScreenshot, onToggleCaptureFrame, onOpenHelp } = props;

    return (
        <div style={barStyle} role="toolbar" aria-label="tools">
            <button
                style={buttonStyle}
                disabled={renderActive}
                onClick={onScreenshot}
                title="save the current view as a PNG [p]"
            >screenshot</button>
            <button
                style={captureFrameVisible ? pressedStyle : buttonStyle}
                disabled={renderActive}
                aria-pressed={captureFrameVisible}
                onClick={onToggleCaptureFrame}
                title="show / hide the area that ends up in exported images [b]"
            >frame</button>
            <button style={buttonStyle} onClick={onOpenHelp} title="help [h]">? help</button>
        </div>
    );

}

export default ToolbarComponent;
