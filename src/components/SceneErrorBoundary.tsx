import { Component, ErrorInfo, ReactNode } from "react";
import { NotificationUtil } from "../utils/NotificationUtil";
import { Box, Button } from "@mui/material";
import { FLOAT_CARD_SX, PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { WARNING_COLOR } from "./panelStyles";

interface ISceneErrorBoundaryState {
    error?: Error;
}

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
            <Box role="alert" sx={{ ...FLOAT_CARD_SX, position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: 'min(420px, calc(100% - 24px))', p: '16px 18px', borderColor: WARNING_COLOR, zIndex: 15 }}>
                <Box sx={{ fontWeight: 600, color: WARNING_COLOR }}>the 3D view could not be shown</Box>
                <Box component="p" sx={{ m: '8px 0' }}>
                    This app needs WebGL. Make sure hardware acceleration is turned on in the browser settings, or try another browser.
                </Box>
                <Box component="p" sx={{ m: '8px 0', fontSize: '13px', color: PANEL_TEXT_DIM, wordBreak: 'break-word' }}>{NotificationUtil.toMessage(error)}</Box>
                <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: '12px' }}>
                    <Button onClick={() => window.location.reload()}>reload</Button>
                </Box>
            </Box>
        );
    }

}

export default SceneErrorBoundary;
