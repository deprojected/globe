import { LinearProgress } from "@mui/material";
import { useEffect, useState } from "react";
import { ILoadProgress, LoadProgressUtil } from "../utils/LoadProgressUtil";
import { FONT_FAMILY } from "../utils/FontUtil";

const ACCENT = '#e6c84a';
const ERROR = '#e6744a';

/**
 * time to fade out once everything is loaded
 */
const FADE_MS = 400;

const cardStyle: React.CSSProperties = {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
    width: 'min(320px, calc(100% - 24px))',
    padding: '10px 12px',
    backgroundColor: 'rgba(30, 30, 28, 0.85)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '4px',
    color: '#e6e6e6',
    fontFamily: FONT_FAMILY,
    fontSize: '11px',
    lineHeight: '17px',
    userSelect: 'none',
    boxSizing: 'border-box',
    zIndex: 15,
    transition: `opacity ${FADE_MS}ms`,
};
const rowStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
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
        <div
            role="status"
            aria-live="polite"
            style={{ ...cardStyle, opacity: fading ? 0 : 1, pointerEvents: failed ? 'auto' : 'none' }}
        >
            <div style={rowStyle}>
                <span style={{ color: failed ? ERROR : undefined }}>{status}{failed ? '' : ' …'}</span>
                <span style={{ opacity: 0.6 }}>
                    {progress.total > 0 ? `${formatMegabytes(progress.loaded)} / ${formatMegabytes(progress.total)} MB` : ''}
                </span>
            </div>
            <LinearProgress
                variant={downloading || failed ? 'determinate' : 'indeterminate'}
                value={percent}
                sx={{
                    height: '4px',
                    margin: '4px 0',
                    borderRadius: '2px',
                    backgroundColor: 'rgba(255, 255, 255, 0.15)',
                    '& .MuiLinearProgress-bar': {
                        backgroundColor: failed ? ERROR : ACCENT,
                    },
                }}
            />
            {failed ? (
                <>
                    {progress.errors.map(error => (
                        <div key={error} style={{ color: ERROR, wordBreak: 'break-word' }}>{error}</div>
                    ))}
                    <div style={{ ...rowStyle, justifyContent: 'flex-end', marginTop: '4px' }}>
                        <button style={buttonStyle} onClick={() => window.location.reload()}>reload</button>
                    </div>
                </>
            ) : null}
        </div>
    );

}

export default LoadingComponent;
