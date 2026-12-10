import { FONT_FAMILY } from "../utils/FontUtil";
import { BUTTON_STYLE } from "./panelStyles";

export interface IToolbarProps {
    onOpenHelp: () => void;
}


/**
 * no frame around the button (a frame marks a panel), the button sits where it was inside the former frame (12px margin, 4px padding and 1px border),
 * in line with the open buttons of the collapsed panels
 */
const barStyle: React.CSSProperties = {
    position: 'absolute',
    bottom: '17px',
    right: '17px',
    display: 'flex',
    fontFamily: FONT_FAMILY,
    fontSize: '11px',
    userSelect: 'none',
    zIndex: 10,
};
/**
 * the button's light tint over the panels' dark background, it has no panel behind it, so it brings its own (readable over the globe on small screens)
 */
const helpButtonStyle: React.CSSProperties = {
    ...BUTTON_STYLE,
    backgroundColor: 'rgba(48, 48, 46, 0.9)',
};
/**
 * the help button in the bottom right corner (the screenshot button is in the capture panel)
 * keeps the help usable on touch devices and makes it discoverable
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function ToolbarComponent(props: IToolbarProps) {

    const { onOpenHelp } = props;

    return (
        <div style={barStyle} role="toolbar" aria-label="tools">
            <button style={helpButtonStyle} onClick={onOpenHelp} title="help [h]">? help</button>
        </div>
    );

}

export default ToolbarComponent;
