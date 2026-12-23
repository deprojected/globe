import { Box } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { NotificationUtil } from "../utils/NotificationUtil";
import { FLOAT_CARD_SX, PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { ACCENT } from "./panelStyles";

export interface IDropOverlayProps {
    /**
     * the files dropped anywhere on the window
     */
    onFiles: (files: File[]) => void;
    /**
     * true while a keyframe sequence renders: files dropped then are refused
     */
    disabled: boolean;
}

/**
 * true if what is dragged holds files (not text or a link dragged out of the page)
 */
const holdsFiles = (e: DragEvent): boolean => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');

/**
 * the whole window takes files: while files are dragged over it, a card in the middle tells what can be dropped and where it goes
 * every drop on the window is swallowed, also of other things than files, a file dropped would otherwise make the browser open it (and lose the scene)
 * the overlay lets the pointer pass (pointer-events none), the window receives the drop wherever it happens
 *
 * @author deprojected
 * @since 23.12.2026
 */
function DropOverlayComponent(props: IDropOverlayProps) {

    const [shown, setShown] = useState<boolean>(false);

    // the listeners are added once, they reach the current props through refs
    const onFilesRef = useRef(props.onFiles);
    onFilesRef.current = props.onFiles;
    const disabledRef = useRef(props.disabled);
    disabledRef.current = props.disabled;

    useEffect(() => {
        // dragenter and dragleave come for every element the pointer passes, the overlay hides once it left as many as it entered
        let depth = 0;
        const handleEnter = (e: DragEvent) => {
            if (holdsFiles(e)) {
                depth++;
                setShown(true);
            }
        };
        const handleOver = (e: DragEvent) => {
            e.preventDefault();
            if (e.dataTransfer && holdsFiles(e)) {
                e.dataTransfer.dropEffect = 'copy';
            }
        };
        const handleLeave = (e: DragEvent) => {
            if (holdsFiles(e)) {
                depth = Math.max(0, depth - 1);
                if (depth === 0) {
                    setShown(false);
                }
            }
        };
        const handleDrop = (e: DragEvent) => {
            e.preventDefault();
            depth = 0;
            setShown(false);
            const files = Array.from(e.dataTransfer?.files ?? []);
            if (files.length === 0) {
                return;
            }
            if (disabledRef.current) {
                NotificationUtil.warning('files can be dropped once the render is done');
                return;
            }
            onFilesRef.current(files);
        };
        window.addEventListener('dragenter', handleEnter);
        window.addEventListener('dragover', handleOver);
        window.addEventListener('dragleave', handleLeave);
        window.addEventListener('drop', handleDrop);
        return () => {
            window.removeEventListener('dragenter', handleEnter);
            window.removeEventListener('dragover', handleOver);
            window.removeEventListener('dragleave', handleLeave);
            window.removeEventListener('drop', handleDrop);
        };
    }, []);

    if (!shown) {
        return null;
    }

    const rows: [string, string][] = [
        ['.kml  .kmz', 'flights, FlightAware track logs'],
        ['.geojson', `geodata, up to ${GeoJsonLayerUtil.formatBytes(GeoJsonLayerUtil.MAX_FILE_BYTES)}`],
        ['.json', 'keyframes, a style or geodata'],
    ];

    return (
        <Box sx={{ position: 'fixed', inset: 0, zIndex: 20, pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(10, 10, 9, 0.45)' }}>
            <Box role="status" sx={{ ...FLOAT_CARD_SX, padding: '24px 32px', border: `2px dashed ${props.disabled ? PANEL_TEXT_DIM : ACCENT}`, maxWidth: 'calc(100vw - 32px)' }}>
                <Box sx={{ fontSize: '18px', color: props.disabled ? PANEL_TEXT_DIM : '#f3dc80', mb: props.disabled ? 0 : '12px' }}>
                    {props.disabled ? 'files can be dropped once the render is done' : 'drop to add'}
                </Box>
                {props.disabled ? null : rows.map(([extension, what]) => (
                    <Box key={extension} sx={{ display: 'flex', gap: '16px', lineHeight: 1.8 }}>
                        <Box sx={{ width: 90, flex: 'none', color: PANEL_TEXT_DIM, whiteSpace: 'pre' }}>{extension}</Box>
                        <Box>{what}</Box>
                    </Box>
                ))}
            </Box>
        </Box>
    );

}

export default DropOverlayComponent;
