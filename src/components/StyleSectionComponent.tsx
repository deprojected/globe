import { ChangeEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { NotificationUtil } from "../utils/NotificationUtil";
import { IStyle, IStyleState, StyleUtil } from "../utils/StyleUtil";
import { FIELD_BUTTON_STYLE, FIELD_WIDTH, GROW_INPUT_STYLE, ICON_BUTTON_STYLE, ROW_STYLE, SECTION_STYLE, WARNING_COLOR, toRowTitleStyle } from "./panelStyles";

export interface IStyleSectionProps {
    /**
     * what a style decides about
     */
    state: IStyleState;
    /**
     * opens the section, a new count opens it again
     */
    openRequest?: number;
    /**
     * apply a style's display settings, layers, symbology and visibility (see StyleUtil.apply)
     */
    onApplyStyle: (style: IStyle) => void;
    /**
     * the display settings and the items, shown with the management of the styles when the section is opened
     */
    children?: ReactNode;
}

/**
 * the row titles of the view panel, so fields line up with those of the view above
 */
const ROW_TITLE_STYLE = toRowTitleStyle('60px');
const STYLE_TITLE_STYLE: React.CSSProperties = { ...ROW_TITLE_STYLE, opacity: 1 };
/**
 * two icon buttons as wide together as one field button (with the gap between them), so they line up with the fields above
 */
const PAIR_BUTTON_STYLE: React.CSSProperties = { ...ICON_BUTTON_STYLE, width: `calc((${FIELD_WIDTH} - 6px) / 2)` };


/**
 * the style part of the style tab: a dropdown to switch between styles, opened (▾) the display settings, a name to save the look under (the chosen saved style's own name updates it, another name saves a new style) and deleting the chosen saved style
 * a style holds the display settings, the look of the layers and items and which of them are shown (see StyleUtil), the dropdown marks the chosen style as changed once the globe no longer looks as it says
 *
 * @author deprojected
 * @since 12.12.2026
 */
function StyleSectionComponent(props: IStyleSectionProps) {

    const { state, openRequest, onApplyStyle, children } = props;

    const [styles, setStyles] = useState<IStyle[]>(StyleUtil.load);
    const [stored, setStored] = useState<boolean>(true);
    useEffect(() => {
        setStored(StyleUtil.save(styles));
    }, [styles]);

    const [activeId, setActiveId] = useState<string>(StyleUtil.loadActiveId);
    useEffect(() => {
        StyleUtil.saveActiveId(activeId);
    }, [activeId]);

    // open from the start, the style tab is where the settings of the style are edited
    const [manageOpen, setManageOpen] = useState<boolean>(true);
    useEffect(() => {
        if (openRequest) {
            setManageOpen(true);
        }
    }, [openRequest]);
    /**
     * the name the current look is saved under: the chosen saved style's name (save updates it), empty for a built-in style, a changed name saves a new style
     */
    const [name, setName] = useState<string>('');

    const allStyles = useMemo(() => [...StyleUtil.BUILT_IN, ...styles], [styles]);
    const active = allStyles.find(s => s.id === activeId);
    const changed = useMemo(() => !!active && !StyleUtil.isApplied(active, state), [active, state]);

    const choose = (id: string) => {
        const style = allStyles.find(s => s.id === id);
        if (style) {
            setActiveId(style.id);
            onApplyStyle(style);
        }
    };

    /**
     * the current look saved under the given name, replacing a saved style of the same name
     */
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

    const saved = active && !active.builtIn ? active : undefined;
    useEffect(() => {
        setName(saved ? saved.name : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [saved?.id, saved?.name]);
    const trimmed = name.trim();
    const updating = !!saved && trimmed === saved.name;

    /**
     * by the name: the chosen saved style's own name updates it, any other name saves a new style (replacing a saved style of that name)
     */
    const save = () => {
        if (trimmed.length === 0) {
            return;
        }
        if (updating) {
            setStyles(prev => prev.map(s => s.id === saved!.id ? { ...StyleUtil.capture(s.name, state), id: s.id } : s));
        } else {
            saveAs(trimmed);
        }
    };

    const saveTitle = trimmed.length === 0
        ? 'enter a name to save the current look as a style'
        : updating
            ? `update ${trimmed} to the current display settings, look and visibility of the layers and items`
            : styles.some(s => s.name === trimmed)
                ? `replace the saved style ${trimmed} with the current look`
                : `save the current look as a new style, ${trimmed}`;

    /**
     * the current look as a style file, under the name entered (or the chosen style's), so an unchanged style exports as it is
     */
    const exportName = trimmed || active?.name || 'style';
    const exportStyle = () => {
        const style = StyleUtil.capture(exportName, state);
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
        file.text().then(text => {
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
            NotificationUtil.info(`imported the style ${style.name} from ${file.name}${existing ? ', it replaces the saved style of that name' : ''}`);
        }).catch(error => NotificationUtil.error(`could not import ${file.name}: ${NotificationUtil.toMessage(error)}`, error));
    };

    const deleteActive = () => {
        setStyles(prev => prev.filter(s => s.id !== activeId));
        // the look stays, the dropdown shows it against the default style
        setActiveId(StyleUtil.DEFAULT_ID);
    };

    return (
        <div style={{ ...SECTION_STYLE, userSelect: 'none' }}>

            <div style={ROW_STYLE}>
                {/* as wide as the row titles below, so the dropdown lines up with the fields of the view (i.e. the instant) */}
                <span style={STYLE_TITLE_STYLE}>style</span>
                <select
                    style={GROW_INPUT_STYLE}
                    value={active ? active.id : ''}
                    title="apply a style: the display settings, the look of the layers and items and which of them are shown"
                    onChange={e => choose(e.target.value)}
                >
                    {active ? null : <option value="" disabled>(none)</option>}
                    {allStyles.map(style => (
                        <option key={style.id} value={style.id}>
                            {style.name}{style.builtIn ? ' (built-in)' : ''}{style.id === activeId && changed ? ' (changed)' : ''}
                        </option>
                    ))}
                </select>
                {active && changed ? (
                    <button style={ICON_BUTTON_STYLE} title={`apply ${active.name} again, undoing the changes`} aria-label="reset" onClick={() => onApplyStyle(active)}>↻</button>
                ) : null}
                <button style={ICON_BUTTON_STYLE} title={manageOpen ? 'hide the settings of the style' : 'show the settings of the style: display settings, the look and visibility of the items, saving a built-in style under a new name, renaming, updating or deleting a saved one'} onClick={() => setManageOpen(open => !open)}>{manageOpen ? '▴' : '▾'}</button>
            </div>

            {manageOpen ? (
                <>
                    <div style={{ marginTop: '6px' }}>
                        {children}
                    </div>
                    {/* the name decides: the chosen saved style's own name updates it, a new name saves a new style */}
                    <div style={{ ...SECTION_STYLE, userSelect: 'text' }}>
                        <div style={ROW_STYLE}>
                            <span style={ROW_TITLE_STYLE}>name</span>
                            <input
                                type="text"
                                style={GROW_INPUT_STYLE}
                                value={name}
                                placeholder="name of a new style"
                                title="the chosen style's own name updates it, a new name saves a new style"
                                onChange={e => setName(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && save()}
                            />
                            <button
                                style={{ ...PAIR_BUTTON_STYLE, opacity: trimmed.length > 0 ? 1 : 0.5 }}
                                disabled={trimmed.length === 0}
                                title={saveTitle}
                                aria-label={updating ? 'update' : 'save'}
                                onClick={save}
                            >✓</button>
                            <button
                                style={{ ...PAIR_BUTTON_STYLE, opacity: saved ? 1 : 0.5 }}
                                disabled={!saved}
                                title={saved ? `delete ${saved.name}` : 'built-in styles can not be deleted'}
                                aria-label="delete"
                                onClick={deleteActive}
                            >✕</button>
                        </div>
                        <div style={ROW_STYLE}>
                            <span style={ROW_TITLE_STYLE}>file</span>
                            <button
                                style={{ ...FIELD_BUTTON_STYLE, marginLeft: 'auto' }}
                                title={`download the current look as a style file, named ${exportName} (the name above, or the chosen style's)`}
                                onClick={exportStyle}
                            >export</button>
                            <button
                                style={FIELD_BUTTON_STYLE}
                                title="load a style file: it is saved as a style (replacing a saved style of the same name) and applied"
                                onClick={() => importRef.current?.click()}
                            >import</button>
                            <input ref={importRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={importStyle} />
                        </div>
                        {!stored ? <div style={{ ...ROW_STYLE, color: WARNING_COLOR }}>styles could not be stored in this browser</div> : null}
                    </div>
                </>
            ) : null}

        </div>
    );

}

export default StyleSectionComponent;
