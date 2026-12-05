import { ReactNode, useEffect, useRef, useState } from "react";
import { LoadProgressUtil } from "../utils/LoadProgressUtil";
import { FONT_FAMILY } from "../utils/FontUtil";

const STORAGE_KEY = 'globe.welcome.v1';

const ACCENT = '#e6c84a';

/**
 * true if the welcome was dismissed before (in this browser)
 */
export const isWelcomeDismissed = (): boolean => {
    try {
        return window.localStorage.getItem(STORAGE_KEY) === 'dismissed';
    } catch {
        return false;
    }
};

export const storeWelcomeDismissed = (): void => {
    try {
        window.localStorage.setItem(STORAGE_KEY, 'dismissed');
    } catch {
        // storage unavailable (i.e. private mode), the welcome shows again on the next visit
    }
};

export interface IWelcomeProps {
    open: boolean;
    /**
     * true while no sample flight is loaded, offers to load it
     */
    sampleAvailable: boolean;
    onClose: () => void;
    onOpenHelp: () => void;
    onLoadSample: () => void;
}

const cardStyle: React.CSSProperties = {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
    width: 'min(400px, calc(100% - 24px))',
    padding: '10px 12px',
    backgroundColor: 'rgba(30, 30, 28, 0.94)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '4px',
    color: '#e6e6e6',
    fontFamily: FONT_FAMILY,
    fontSize: '12px',
    lineHeight: '18px',
    boxSizing: 'border-box',
    zIndex: 15,
};
const buttonStyle: React.CSSProperties = {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    borderRadius: '2px',
    color: '#e6e6e6',
    fontFamily: 'inherit',
    fontSize: '11px',
    padding: '2px 8px',
    cursor: 'pointer',
};
const keyStyle: React.CSSProperties = {
    display: 'inline-block',
    minWidth: '14px',
    padding: '0 4px',
    border: '1px solid rgba(255, 255, 255, 0.3)',
    borderRadius: '2px',
    textAlign: 'center',
    color: ACCENT,
};

const Tip = (props: { children: ReactNode }) => (
    <li style={{ margin: '2px 0', opacity: 0.85 }}>{props.children}</li>
);

/**
 * short introduction for first time visitors, shown once the globe has loaded
 * points to the help and to the sample flight, dismissed for good with any of its buttons, ✕ or "esc"
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function WelcomeComponent(props: IWelcomeProps) {

    const { open, sampleAvailable, onClose, onOpenHelp, onLoadSample } = props;

    // the loading indicator takes the same place, the welcome waits until loading is complete
    const [loaded, setLoaded] = useState<boolean>(false);
    useEffect(() => {
        return LoadProgressUtil.subscribe(progress => {
            if (progress.complete && progress.errors.length === 0) {
                setLoaded(true);
            }
        });
    }, []);

    const primaryRef = useRef<HTMLButtonElement>(null);
    const visible = open && loaded;
    useEffect(() => {
        if (visible) {
            primaryRef.current?.focus();
        }
    }, [visible]);

    if (!visible) {
        return null;
    }

    const dismiss = (action?: () => void) => {
        storeWelcomeDismissed();
        onClose();
        action?.();
    };

    return (
        <div role="dialog" aria-labelledby="welcome-title" style={cardStyle}>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span id="welcome-title" style={{ color: ACCENT }}>welcome</span>
                <button style={{ ...buttonStyle, padding: '1px 6px' }} onClick={() => dismiss()} title="close [esc]">✕</button>
            </div>

            <p style={{ margin: '6px 0', opacity: 0.85 }}>
                This globe shows the earth at any moment in time, with daylight, night lights and the line between day and night.
            </p>

            <ul style={{ margin: '6px 0', paddingLeft: '18px' }}>
                <Tip>drag to rotate, scroll to zoom</Tip>
                <Tip>change the time and the curvature in the keyframes panel (top right)</Tip>
                <Tip>add a flight to follow it and render an animation</Tip>
                <Tip>press <span style={keyStyle}>h</span> or "? help" (bottom right) at any time</Tip>
            </ul>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px', marginTop: '8px' }}>
                {sampleAvailable ? (
                    <button style={buttonStyle} onClick={() => dismiss(onLoadSample)} title="a generated flight from Vienna to Tokyo">load sample flight</button>
                ) : null}
                <button style={buttonStyle} onClick={() => dismiss(onOpenHelp)}>open help</button>
                <button ref={primaryRef} style={{ ...buttonStyle, borderColor: ACCENT, color: ACCENT }} onClick={() => dismiss()}>start</button>
            </div>

        </div>
    );

}

export default WelcomeComponent;
