import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Menu, MenuItem } from "@mui/material";
import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { NotificationUtil } from "../utils/NotificationUtil";
import { IStyle, IStyleState, StyleUtil } from "../utils/StyleUtil";
import { PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { MoreIcon, ResetIcon } from "./PanelIcons";
import { PaneField, PaneSelect } from "./PaneUi";
import { WARNING_COLOR } from "./panelStyles";

export interface IStyleSectionProps {
    /**
     * what a style decides about
     */
    state: IStyleState;
    /**
     * apply a style's display settings, layers, symbology and visibility (see StyleUtil.apply)
     */
    onApplyStyle: (style: IStyle) => void;
    /**
     * a style file dropped on the window, saved as a style and applied as "import" does, a new count imports again
     */
    importRequest?: { text: string, fileName: string, count: number };
}

/**
 * the row of the styles, pinned below the style tab: a dropdown to switch between styles, ↻ to apply the chosen one again once the globe no longer looks as it says, save (updates the chosen saved style, or names a new one for a built-in style), and a menu to save under a new name, export, import and delete
 * a style holds the display settings, the look of the layers and items and which of them are shown (see StyleUtil)
 *
 * @author deprojected
 * @since 12.12.2026
 */
function StyleSectionComponent(props: IStyleSectionProps) {

    const { state, onApplyStyle, importRequest } = props;

    const [styles, setStyles] = useState<IStyle[]>(StyleUtil.load);
    const [stored, setStored] = useState<boolean>(true);
    useEffect(() => {
        setStored(StyleUtil.save(styles));
    }, [styles]);

    const [activeId, setActiveId] = useState<string>(StyleUtil.loadActiveId);
    useEffect(() => {
        StyleUtil.saveActiveId(activeId);
    }, [activeId]);

    const allStyles = useMemo(() => [...StyleUtil.BUILT_IN, ...styles], [styles]);
    const active = allStyles.find(s => s.id === activeId);
    const changed = useMemo(() => !!active && !StyleUtil.isApplied(active, state), [active, state]);
    const saved = active && !active.builtIn ? active : undefined;

    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
    /**
     * the name entered in the dialog saving a new style, undefined while the dialog is closed
     */
    const [newName, setNewName] = useState<string | undefined>(undefined);
    const trimmed = newName?.trim() ?? '';

    const choose = (id: string) => {
        const style = allStyles.find(s => s.id === id);
        if (style) {
            setActiveId(style.id);
            onApplyStyle(style);
        }
    };

    /**
     * the current look saved under the given name, replacing a saved style of the same name, chosen in the dropdown
     */
    const saveAs = (name: string) => {
        if (name.length === 0) {
            return;
        }
        const existing = styles.find(s => s.name === name);
        const style = { ...StyleUtil.capture(name, state), ...(existing ? { id: existing.id } : {}) };
        setStyles(prev => existing ? prev.map(s => s.id === existing.id ? style : s) : [...prev, style]);
        setActiveId(style.id);
    };

    /**
     * the chosen saved style updated to the current look, a built-in style can not be changed: the look is saved under a new name
     */
    const save = () => {
        if (saved) {
            setStyles(prev => prev.map(s => s.id === saved.id ? { ...StyleUtil.capture(s.name, state), id: s.id } : s));
        } else {
            setNewName('');
        }
    };

    /**
     * the current look as a style file, under the chosen style's name, so an unchanged style exports as it is
     */
    const exportStyle = () => {
        const style = StyleUtil.capture(active?.name ?? 'style', state);
        const blob = new Blob([StyleUtil.toFileText(style)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = StyleUtil.toFileName(style);
        link.click();
        URL.revokeObjectURL(url);
    };

    const importRef = useRef<HTMLInputElement>(null);
    /**
     * a style file saved as a style (replacing a saved style of the same name), chosen and applied
     */
    const importStyle = (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) {
            return;
        }
        file.text().then(text => importStyleText(text, file.name)).catch(error => NotificationUtil.error(`could not import ${file.name}: ${NotificationUtil.toMessage(error)}`, error));
    };
    /**
     * the style of a style file, saved (replacing a saved style of the same name), chosen and applied
     * @throws if the file is no json or no style
     */
    const importStyleText = (text: string, fileName: string) => {
        let imported: IStyle;
        try {
            imported = StyleUtil.fromFileText(text);
        } catch (error) {
            throw error instanceof SyntaxError ? new Error('not a valid JSON file') : error;
        }
        const existing = styles.find(s => s.name === imported.name);
        const style = existing ? { ...imported, id: existing.id } : imported;
        setStyles(prev => existing ? prev.map(s => s.id === existing.id ? style : s) : [...prev, style]);
        setActiveId(style.id);
        onApplyStyle(style);
        NotificationUtil.info(`imported the style ${style.name} from ${fileName}${existing ? ', it replaces the saved style of that name' : ''}`);
    };
    // dropped on the window
    useEffect(() => {
        if (importRequest) {
            try {
                importStyleText(importRequest.text, importRequest.fileName);
            } catch (error) {
                NotificationUtil.error(`could not import ${importRequest.fileName}: ${NotificationUtil.toMessage(error)}`, error);
            }
        }
    }, [importRequest]); // eslint-disable-line react-hooks/exhaustive-deps

    const deleteActive = () => {
        setStyles(prev => prev.filter(s => s.id !== activeId));
        // the look stays, the dropdown shows it against the default style
        setActiveId(StyleUtil.DEFAULT_ID);
    };

    const closeMenu = () => setMenuAnchor(null);

    return (
        <Box sx={{ userSelect: 'none' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <PaneSelect
                    value={active ? active.id : ''}
                    aria-label="style"
                    title="apply a style: the display settings, the look of the layers and items and which of them are shown"
                    onChange={e => choose(e.target.value)}
                >
                    {active ? null : <option value="" disabled>(none)</option>}
                    {allStyles.map(style => (
                        <option key={style.id} value={style.id}>
                            {style.name}{style.builtIn ? ' (built-in)' : ''}
                        </option>
                    ))}
                </PaneSelect>
                {active && changed ? (
                    <IconButton aria-label="apply the style again" title={`apply ${active.name} again, undoing the changes`} onClick={() => onApplyStyle(active)}><ResetIcon fontSize="small" /></IconButton>
                ) : null}
                <Button
                    disabled={!!saved && !changed}
                    title={saved ? `update ${saved.name} to the current look` : 'save the current look as a new style (a built-in style can not be changed)'}
                    onClick={save}
                >save</Button>
                <IconButton aria-label="more: save as, export, import, delete" title="save as a new style, export, import, delete" onClick={e => setMenuAnchor(e.currentTarget)}><MoreIcon fontSize="small" /></IconButton>
            </Box>
            {changed ? <Box sx={{ fontSize: '12px', color: PANEL_TEXT_DIM, mt: '4px' }}>changed from {active?.name}, ↻ applies it again</Box> : null}
            {!stored ? <Box sx={{ color: WARNING_COLOR, mt: '4px' }}>styles could not be stored in this browser</Box> : null}

            <Menu anchorEl={menuAnchor} open={!!menuAnchor} onClose={closeMenu} anchorOrigin={{ vertical: 'top', horizontal: 'right' }} transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
                <MenuItem onClick={() => { closeMenu(); setNewName(''); }}>save as a new style…</MenuItem>
                <MenuItem title="download the current look as a style file" onClick={() => { closeMenu(); exportStyle(); }}>export {active?.name ?? 'style'}</MenuItem>
                <MenuItem title="load a style file: it is saved as a style (replacing a saved style of the same name) and applied" onClick={() => { closeMenu(); importRef.current?.click(); }}>import…</MenuItem>
                <MenuItem disabled={!saved} onClick={() => { closeMenu(); deleteActive(); }}>{saved ? `delete ${saved.name}` : 'built-in styles can not be deleted'}</MenuItem>
            </Menu>
            <input ref={importRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={importStyle} />

            <Dialog open={newName !== undefined} onClose={() => setNewName(undefined)} slotProps={{ paper: { sx: { width: 340 } } }}>
                <DialogTitle sx={{ fontSize: '17px' }}>save as a new style</DialogTitle>
                <DialogContent>
                    <PaneField
                        mono={false}
                        autoFocus
                        fullWidth
                        placeholder="name"
                        value={newName ?? ''}
                        inputProps={{ 'aria-label': 'name of the new style' }}
                        onChange={e => setNewName(e.target.value)}
                        onKeyDown={e => {
                            if (e.key === 'Enter' && trimmed.length > 0) {
                                saveAs(trimmed);
                                setNewName(undefined);
                            }
                        }}
                    />
                    <Box sx={{ fontSize: '12px', color: PANEL_TEXT_DIM, mt: 1, minHeight: 18 }}>
                        {styles.some(s => s.name === trimmed) ? `replaces the saved style ${trimmed}` : 'the display settings, the look of the layers and items and which of them are shown'}
                    </Box>
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button onClick={() => setNewName(undefined)}>cancel</Button>
                    <Button disabled={trimmed.length === 0} onClick={() => { saveAs(trimmed); setNewName(undefined); }}>save</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );

}

export default StyleSectionComponent;
