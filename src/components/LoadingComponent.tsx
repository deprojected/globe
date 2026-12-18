import { Box, Button, LinearProgress } from "@mui/material";
import { useEffect, useState } from "react";
import { ILoadProgress, LoadProgressUtil } from "../utils/LoadProgressUtil";
import { FONT_FAMILY } from "../utils/FontUtil";
import { FLOAT_CARD_SX, PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { ACCENT, WARNING_COLOR } from "./panelStyles";


/**
 * time to fade out once everything is loaded
 */
const FADE_MS = 400;

const formatMegabytes = (bytes: number): string => (bytes / 1024 / 1024).toFixed(1);

/**
 * progress of the initial downloads (textures, elevation, borders) and of building the globe
 * shown centered while loading and faded out once complete, failed downloads stay listed with a reload button
 * does not block the panels (i.e. the help can be opened while loading)
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function LoadingComponent() {

    const [progress, setProgress] = useState<ILoadProgress>(LoadProgressUtil.getProgress);
    const [hidden, setHidden] = useState<boolean>(false);

    // progress is reported for every received chunk, the view updates at most once per animation frame
    useEffect(() => {
        let frame = 0;
        const unsubscribe = LoadProgressUtil.subscribe(next => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => setProgress(next));
        });
        return () => {
            cancelAnimationFrame(frame);
            unsubscribe();
        };
    }, []);

    const failed = progress.errors.length > 0;
    const fading = progress.complete && !failed;

    // unmount after fading out, a later download (i.e. a layer loaded on demand) shows the indicator again
    useEffect(() => {
        if (!fading) {
            setHidden(false);
            return;
        }
        const timeout = window.setTimeout(() => setHidden(true), FADE_MS);
        return () => window.clearTimeout(timeout);
    }, [fading]);

    if (hidden) {
        return null;
    }

    const downloading = progress.items.some(item => !item.done && item.total !== 0);
    const percent = progress.total > 0 ? Math.min(100, progress.loaded / progress.total * 100) : 0;
    const status = failed
        ? 'loading failed'
        : downloading || progress.items.length === 0 ? 'loading globe' : 'preparing globe';

    return (
        <Box
            role="status"
            aria-live="polite"
            sx={{
                ...FLOAT_CARD_SX,
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                width: 'min(360px, calc(100% - 24px))',
                userSelect: 'none',
                zIndex: 15,
                transition: `opacity ${FADE_MS}ms`,
                opacity: fading ? 0 : 1,
                pointerEvents: failed ? 'auto' : 'none',
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px' }}>
                <Box component="span" sx={{ fontWeight: 600, color: failed ? WARNING_COLOR : undefined }}>{status}{failed ? '' : ' …'}</Box>
                <Box component="span" sx={{ fontFamily: FONT_FAMILY, fontSize: '13px', color: PANEL_TEXT_DIM }}>
                    {progress.total > 0 ? `${formatMegabytes(progress.loaded)} / ${formatMegabytes(progress.total)} MB` : ''}
                </Box>
            </Box>
            <LinearProgress
                variant={downloading || failed ? 'determinate' : 'indeterminate'}
                value={percent}
                sx={{
                    height: '6px',
                    mt: '10px',
                    borderRadius: '3px',
                    backgroundColor: '#2a2a27',
                    '& .MuiLinearProgress-bar': {
                        borderRadius: '3px',
                        backgroundColor: failed ? WARNING_COLOR : ACCENT,
                    },
                }}
            />
            {failed ? (
                <>
                    {progress.errors.map(error => (
                        <Box key={error} sx={{ mt: '10px', fontSize: '13px', color: WARNING_COLOR, wordBreak: 'break-word' }}>{error}</Box>
                    ))}
                    <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: '12px' }}>
                        <Button onClick={() => window.location.reload()}>reload</Button>
                    </Box>
                </>
            ) : null}
        </Box>
    );

}

export default LoadingComponent;
