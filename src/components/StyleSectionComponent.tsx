import { ReactNode, useEffect, useMemo, useState } from "react";
import { IStyle, StyleUtil } from "../utils/StyleUtil";
import { IGeoJsonLayer } from "./types/IGeoJsonLayer";
import { ILayerSettings } from "./types/ILayerSettings";
import { TLabelStyles } from "./types/ILabelSymbol";
import { TRouteStyles } from "./types/IRouteSymbol";
import { FIELD_WIDTH, GROW_INPUT_STYLE, ICON_BUTTON_STYLE, ROW_STYLE, SECTION_STYLE, WARNING_COLOR, toRowTitleStyle } from "./panelStyles";

export interface IStyleSectionProps {
    layers: ILayerSettings;
    geoJsonLayers: IGeoJsonLayer[];
    /**
     * the base symbols of the labels, part of a style
     */
    labelStyles: TLabelStyles;
    /**
     * the base symbols of the routes, part of a style
     */
    routeStyles: TRouteStyles;
    /**
     * apply a style's display settings and layer looks (see StyleUtil.apply)
     */
    onApplyStyle: (style: IStyle) => void;
    /**
     * the display settings, shown with the management of the styles when the section is opened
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
 * the style part of the view panel: a dropdown to switch between styles, opened (▾) the display settings, a name to save the look under (the chosen saved style's own name updates it, another name saves a new style) and deleting the chosen saved style
 * a style holds the display settings and the look of the layers (see StyleUtil), the dropdown marks the chosen style as changed once the globe no longer looks as it says
 *
 * @author deprojected
 * @since 12.12.2026
 */
function StyleSectionComponent(props: IStyleSectionProps) {

    const { layers, geoJsonLayers, labelStyles, routeStyles, onApplyStyle, children } = props;

    const [styles, setStyles] = useState<IStyle[]>(StyleUtil.load);
    const [stored, setStored] = useState<boolean>(true);
    useEffect(() => {
        setStored(StyleUtil.save(styles));
    }, [styles]);

    const [activeId, setActiveId] = useState<string>(StyleUtil.loadActiveId);
    useEffect(() => {
        StyleUtil.saveActiveId(activeId);
    }, [activeId]);

    const [manageOpen, setManageOpen] = useState<boolean>(false);
    /**
     * the name the current look is saved under: the chosen saved style's name (save updates it), empty for a built-in style, a changed name saves a new style
     */
    const [name, setName] = useState<string>('');

    const allStyles = useMemo(() => [...StyleUtil.BUILT_IN, ...styles], [styles]);
    const active = allStyles.find(s => s.id === activeId);
    const changed = useMemo(() => !!active && !StyleUtil.isApplied(active, layers, geoJsonLayers, labelStyles, routeStyles), [active, layers, geoJsonLayers, labelStyles, routeStyles]);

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
        const style = { ...StyleUtil.capture(name, layers, geoJsonLayers, labelStyles, routeStyles), ...(existing ? { id: existing.id } : {}) };
        setStyles(prev => existing ? prev.map(s => s.id === existing.id ? style : s) : [...prev, style]);
        setActiveId(style.id);
    };

    const saved = active && !active.builtIn ? active : undefined;
    useEffect(() => {
        setName(saved ? saved.name : '');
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
            setStyles(prev => prev.map(s => s.id === saved!.id ? { ...StyleUtil.capture(s.name, layers, geoJsonLayers, labelStyles, routeStyles), id: s.id } : s));
        } else {
            saveAs(trimmed);
        }
    };

    const saveTitle = trimmed.length === 0
        ? 'enter a name to save the current look as a style'
        : updating
            ? `update ${trimmed} to the current display settings and look of the layers`
            : styles.some(s => s.name === trimmed)
                ? `replace the saved style ${trimmed} with the current look`
                : `save the current look as a new style, ${trimmed}`;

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
                    title="apply a style: the display settings and the look of the layers"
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
                <button style={ICON_BUTTON_STYLE} title={manageOpen ? 'hide the settings of the style' : 'show the settings of the style: display settings, saving a built-in style under a new name, renaming, updating or deleting a saved one'} onClick={() => setManageOpen(open => !open)}>{manageOpen ? '▴' : '▾'}</button>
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
                        {!stored ? <div style={{ ...ROW_STYLE, color: WARNING_COLOR }}>styles could not be stored in this browser</div> : null}
                    </div>
                </>
            ) : null}

        </div>
    );

}

export default StyleSectionComponent;
