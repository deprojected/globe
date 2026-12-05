import { Component, ErrorInfo, ReactNode } from "react";
import { NotificationUtil } from "../utils/NotificationUtil";
import { FONT_FAMILY } from "../utils/FontUtil";

interface ISceneErrorBoundaryState {
    error?: Error;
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
    borderLeft: '3px solid #e6744a',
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

/**
 * catches errors of the 3D scene (i.e. a browser without WebGL) and shows a message instead of a blank page
 * the panels outside the scene keep working
 *
 * @author deprojected
 * @since 05.12.2026
 */
class SceneErrorBoundary extends Component<{ children: ReactNode }, ISceneErrorBoundaryState> {

    state: ISceneErrorBoundaryState = {};

    static getDerivedStateFromError(error: Error): ISceneErrorBoundaryState {
        return { error };
    }

    componentDidCatch(error: Error, info: ErrorInfo): void {
        console.error('the 3D view failed', error, info.componentStack);
    }

    render() {
        const { error } = this.state;
        if (!error) {
            return this.props.children;
        }
        return (
            <div role="alert" style={cardStyle}>
                <div style={{ color: '#e6744a' }}>the 3D view could not be shown</div>
                <p style={{ margin: '6px 0', opacity: 0.85 }}>
                    This app needs WebGL. Make sure hardware acceleration is turned on in the browser settings, or try another browser.
                </p>
                <p style={{ margin: '6px 0', opacity: 0.6, wordBreak: 'break-word' }}>{NotificationUtil.toMessage(error)}</p>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button style={buttonStyle} onClick={() => window.location.reload()}>reload</button>
                </div>
            </div>
        );
    }

}

export default SceneErrorBoundary;
