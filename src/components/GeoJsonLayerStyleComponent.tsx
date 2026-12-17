import { useMemo, useState } from "react";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { SymbolUtil, TSymbolProp, TSymbolValue } from "../utils/SymbolUtil";
import { NumberField } from "./NumberFieldComponent";
import { SymbolDialog, SymbolSwatch } from "./SymbolComponent";
import { IGeoJsonLayer, TColorScheme } from "./types/IGeoJsonLayer";
import { ACCENT, BUTTON_STYLE, CHECKBOX_STYLE, GROW_INPUT_STYLE, ICON_BUTTON_STYLE, ITEM_STYLE, ROW_STYLE, toRowTitleStyle } from "./panelStyles";

/**
 * the row titles of the view panel, so the fields line up with those above
 */
const ROW_TITLE_WIDTH = '60px';
const rowTitleStyle = toRowTitleStyle(ROW_TITLE_WIDTH);

/**
 * legend rows shown before "show all", and at most with it
 */
const LEGEND_ROWS_COLLAPSED = 8;
const LEGEND_ROWS_MAX = 200;

export interface IGeoJsonLayerStyleProps {
    layer: IGeoJsonLayer;
    onChange: (change: Partial<IGeoJsonLayer>) => void;
}

/**
 * the symbol dialog open in a layer: of the base symbol (no key) or of a single value
 */
interface ISymbolEditing {
    key?: string;
    anchor: DOMRect;
}

/**
 * a geojson layer in the style: shown or not, its names (label field, order, the names on the ground), symbology (a base symbol, or unique values of a field, each with its own symbol) and the layer's opacity
 *
 * @author deprojected
 * @since 17.12.2026
 */
function GeoJsonLayerStyleComponent(props: IGeoJsonLayerStyleProps) {

    const { layer, onChange } = props;

    const [legendExpanded, setLegendExpanded] = useState<boolean>(false);
    const [editing, setEditing] = useState<ISymbolEditing>();
    /**
     * the swatch of the names on the ground while its dialog is open
     */
    const [namesAnchor, setNamesAnchor] = useState<DOMRect>();

    // eslint-disable-next-line react-hooks/exhaustive-deps
    const counts = useMemo(() => GeoJsonLayerUtil.countGeometries(layer), [layer.features]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const fields = useMemo(() => GeoJsonLayerUtil.fieldsOf(layer), [layer.features]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const numericFields = useMemo(() => fields.filter(field => layer.features.some(f => typeof f.properties[field] === 'number')), [fields]);
    const kind = GeoJsonLayerUtil.kindOf(layer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const values = useMemo(() => GeoJsonLayerUtil.distinctValues(layer), [layer.features, layer.symbol, layer.field, layer.scheme, layer.reversed, layer.period, layer.overrides]);
    /**
     * the base symbol as drawn without a field (a fill's outline color resolved)
     */
    const baseSymbol = useMemo(() => GeoJsonLayerUtil.resolveSymbol(layer.symbol, undefined, layer.symbol.color), [layer.symbol]);

    const toggleEditing = (key: string | undefined, anchor: DOMRect) => {
        setEditing(current => current && current.key === key ? undefined : { key, anchor });
    };

    const changeBase = (prop: TSymbolProp, value: TSymbolValue) => {
        let symbol = SymbolUtil.set(layer.symbol, prop, value);
        // a color picked for the outline is its own
        if (prop === 'outline.color' && symbol.type === 'fill') {
            symbol = { ...symbol, outlineFromFill: false };
        }
        onChange({ symbol });
    };
    const changeOutlineFromFill = (outlineFromFill: boolean) => {
        if (layer.symbol.type === 'fill') {
            // the outline keeps the color it had, so it does not jump when it gets its own
            onChange({ symbol: { ...layer.symbol, outlineFromFill, outline: outlineFromFill ? layer.symbol.outline : { ...layer.symbol.outline, color: baseSymbol.type === 'fill' ? baseSymbol.outline.color : layer.symbol.outline.color } } });
        }
    };
    const changeValue = (key: string, prop: TSymbolProp, value: TSymbolValue) => {
        onChange({ overrides: { ...layer.overrides, [key]: SymbolUtil.setOverride(layer.overrides[key], prop, value) } });
    };
    const resetValue = (key: string, prop?: TSymbolProp) => {
        const { [key]: override, ...rest } = layer.overrides;
        const reset = prop ? SymbolUtil.resetOverride(override, prop) : undefined;
        onChange({ overrides: reset ? { ...rest, [key]: reset } : rest });
    };
    const editedValue = editing?.key !== undefined ? values.find(v => v.key === editing.key) : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const range = useMemo(() => GeoJsonLayerUtil.valueRangeOf(layer), [layer.features, layer.field]);

    /**
     * ends of the gradient in the legend: the numeric range, or the first and last value in order
     */
    const cyclic = GeoJsonLayerUtil.isCyclic(layer.scheme);
    const period = GeoJsonLayerUtil.cyclePeriodOf(layer);
    const formatValue = (value: number) => String(Number(value.toPrecision(4)));
    const rampEnds = (() => {
        if (range) {
            // a cyclic ramp shows one full turn, which ends where it starts
            return (cyclic ? [range.min, range.min + period] : [range.min, range.max]).map(formatValue);
        }
        const labels = values.filter(v => v.key !== '').map(v => v.label);
        return labels.length > 0 ? [labels[0], labels[labels.length - 1]] : ['', ''];
    })();

    const summary = [
        counts.polygons > 0 ? `${counts.polygons} polygons` : '',
        counts.lines > 0 ? `${counts.lines} lines` : '',
        counts.points > 0 ? `${counts.points} points` : '',
    ].filter(text => text.length > 0).join(' · ') || (layer.builtIn === 'mgrs' ? 'made for the view' : layer.builtIn ? 'loading…' : '');

    const shownValues = values.slice(0, legendExpanded ? LEGEND_ROWS_MAX : LEGEND_ROWS_COLLAPSED);
    const symbolName = { point: 'marker', line: 'line', fill: 'fill' }[layer.symbol.type];

    return (
        <div style={ITEM_STYLE}>

            <div style={ROW_STYLE}>
                <span style={rowTitleStyle}>shown</span>
                <input
                    type="checkbox"
                    style={{ ...CHECKBOX_STYLE, flexShrink: 0 }}
                    checked={layer.visible}
                    title="show the layer"
                    onChange={e => onChange({ visible: e.target.checked })}
                />
                <span style={{ opacity: 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '1 1 0', minWidth: 0 }} title={summary}>{summary}</span>
                {layer.builtIn ? (
                    // the look the layer comes with
                    <button style={{ ...ICON_BUTTON_STYLE, marginLeft: 'auto' }} title={`the default look of ${layer.fileName} again`} onClick={() => onChange(GeoJsonLayerUtil.builtInStyle(layer.builtIn!))}>↻</button>
                ) : null}
            </div>

            <div style={ROW_STYLE}>
                <span style={rowTitleStyle}>label</span>
                <select
                    style={GROW_INPUT_STYLE}
                    value={layer.labelField ?? ''}
                    title={'the field that names a feature when a label (+ in labels) is placed on it, none to leave the layer out (layers are searched top down, the first feature within a few pixels gives the label)'}
                    onChange={e => onChange({ labelField: e.target.value || undefined })}
                >
                    <option value="">none</option>
                    {/* a built-in layer's field is listed before its features are loaded */}
                    {(layer.labelField && !fields.includes(layer.labelField) ? [layer.labelField, ...fields] : fields).map(field => <option key={field} value={field}>{field}</option>)}
                </select>
                {/* the names of the features on the ground, from the label field */}
                <input
                    type="checkbox"
                    style={CHECKBOX_STYLE}
                    checked={layer.areaLabels.shown}
                    disabled={!layer.labelField}
                    title={layer.labelField ? `show the names (${layer.labelField}) on the ground, like printed on a globe (names that would overlap one of a layer higher in the list are left out)` : 'choose a label field to show names on the ground'}
                    onChange={e => onChange({ areaLabels: { ...layer.areaLabels, shown: e.target.checked } })}
                />
                <SymbolSwatch
                    symbol={layer.areaLabels}
                    active={!!namesAnchor}
                    title="the names on the ground"
                    onClick={anchor => setNamesAnchor(current => current ? undefined : anchor)}
                />
                {namesAnchor ? (
                    <SymbolDialog
                        anchor={namesAnchor}
                        title={`${layer.fileName}: names`}
                        symbol={layer.areaLabels}
                        // only the names of lines are beside something they can be moved off
                        hidden={kind === 'line' ? undefined : ['offset']}
                        onChange={(prop, value) => onChange({ areaLabels: SymbolUtil.set(layer.areaLabels, prop, value) })}
                        onClose={() => setNamesAnchor(undefined)}
                    />
                ) : null}
            </div>

            {kind !== 'polygon' ? (
                // the order the names are placed in (polygons go by their area)
                <div style={ROW_STYLE}>
                    <span style={rowTitleStyle}>rank</span>
                    <select
                        style={GROW_INPUT_STYLE}
                        value={layer.labelRank?.field ?? ''}
                        title={`the numeric field whose values decide which names are placed first, where they would overlap (none: ${kind === 'point' ? 'in the order of the features' : 'the longer lines first'})`}
                        onChange={e => onChange({ labelRank: e.target.value ? { field: e.target.value, descending: layer.labelRank?.descending ?? true } : undefined })}
                    >
                        <option value="">none</option>
                        {/* a built-in layer's field is listed before its features are loaded */}
                        {(layer.labelRank && !numericFields.includes(layer.labelRank.field) ? [layer.labelRank.field, ...numericFields] : numericFields).map(field => <option key={field} value={field}>{field}</option>)}
                    </select>
                    <button
                        style={ICON_BUTTON_STYLE}
                        disabled={!layer.labelRank}
                        title={layer.labelRank?.descending === false ? 'the lowest values first (i.e. a scale rank), click for the highest first' : 'the highest values first (i.e. a population), click for the lowest first'}
                        onClick={() => layer.labelRank && onChange({ labelRank: { ...layer.labelRank, descending: !layer.labelRank.descending } })}
                    >{layer.labelRank?.descending === false ? '↑' : '↓'}</button>
                </div>
            ) : null}

            <div style={ROW_STYLE}>
                <span style={rowTitleStyle}>symbol</span>
                <select
                    style={GROW_INPUT_STYLE}
                    value={layer.field ?? ''}
                    title="one symbol for all features, or a symbol for every distinct value of a field (each value's color from the scheme, the rest from the base symbol, unless the value sets it)"
                    // overrides and period belong to the values of the previous field
                    onChange={e => onChange({ field: e.target.value || undefined, overrides: {}, period: undefined })}
                >
                    <option value="">single symbol</option>
                    {fields.map(field => <option key={field} value={field}>by {field}</option>)}
                </select>
                {layer.field ? (
                    <select
                        style={{ ...GROW_INPUT_STYLE, flexGrow: 0 }}
                        value={layer.scheme}
                        title="color scheme: categorical schemes give distinct colors (repeating when there are more values), continuous ramps run from the lowest to the highest value (numbers by value, text in order)"
                        onChange={e => onChange({ scheme: e.target.value as TColorScheme })}
                    >
                        <optgroup label="categorical">
                            {Object.keys(GeoJsonLayerUtil.SCHEMES).map(scheme => <option key={scheme} value={scheme}>{scheme}</option>)}
                        </optgroup>
                        <optgroup label="continuous">
                            {Object.keys(GeoJsonLayerUtil.RAMPS).filter(scheme => !GeoJsonLayerUtil.isCyclic(scheme as TColorScheme)).map(scheme => <option key={scheme} value={scheme}>{scheme}</option>)}
                        </optgroup>
                        <optgroup label="cyclic (no seam)">
                            {Array.from(GeoJsonLayerUtil.CYCLIC).map(scheme => <option key={scheme} value={scheme}>{scheme}</option>)}
                        </optgroup>
                    </select>
                ) : null}
                <SymbolSwatch
                    symbol={baseSymbol}
                    active={!!editing && editing.key === undefined}
                    title={layer.field ? `base symbol: what all values share, unless a value sets its own (the colors come from the scheme)` : `${symbolName} symbol of all features`}
                    onClick={anchor => toggleEditing(undefined, anchor)}
                />
            </div>

            {layer.field ? (
                // indented by the row title and the gap (6px), so the legend lines up under the dropdowns
                <div style={{ marginLeft: `calc(${ROW_TITLE_WIDTH} + 6px)` }}>
                    {GeoJsonLayerUtil.isContinuous(layer.scheme) ? (
                        <>
                            <div style={ROW_STYLE}>
                                <div style={{ flexGrow: 1, height: '10px', borderRadius: '2px', border: '1px solid rgba(255, 255, 255, 0.3)', background: GeoJsonLayerUtil.toCssGradient(layer.scheme, layer.reversed) }} />
                                <label style={{ ...ROW_STYLE, gap: '4px', cursor: 'pointer' }} title="run the ramp the other way">
                                    <input
                                        type="checkbox"
                                        style={CHECKBOX_STYLE}
                                        checked={layer.reversed}
                                        onChange={e => onChange({ reversed: e.target.checked })}
                                    />
                                    <span style={{ opacity: 0.6 }}>reverse</span>
                                </label>
                            </div>
                            <div style={{ ...ROW_STYLE, opacity: 0.6 }}>
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rampEnds[0]}</span>
                                <span style={{ marginLeft: 'auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rampEnds[1]}</span>
                                <span style={{ width: '62px', flexShrink: 0 }} />
                            </div>
                            {cyclic && range ? (
                                <div style={ROW_STYLE}>
                                    <span style={{ opacity: 0.6 }} title="the values one full turn of the ramp covers, values this far apart get the same color (i.e. 24 for time zones in hours, 360 for directions in degrees); empty for the field's range">period</span>
                                    <NumberField
                                        min={0}
                                        step={1}
                                        value={layer.period ?? Number(period.toPrecision(6))}
                                        onChange={value => onChange({ period: value > 0 ? value : undefined })}
                                    />
                                    {layer.period !== undefined ? (
                                        <button style={BUTTON_STYLE} title="one turn over the field's range again" onClick={() => onChange({ period: undefined })}>range</button>
                                    ) : <span style={{ opacity: 0.6 }}>(range)</span>}
                                </div>
                            ) : null}
                        </>
                    ) : null}
                    {shownValues.map(value => (
                        <div key={value.key} style={ROW_STYLE}>
                            <SymbolSwatch
                                symbol={value.symbol}
                                active={editing?.key === value.key}
                                title={`${symbolName} symbol of ${value.label}${value.override ? ' (sets its own properties)' : ''}`}
                                onClick={anchor => toggleEditing(value.key, anchor)}
                            />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontStyle: value.key === '' ? 'italic' : undefined }} title={value.label}>{value.label}</span>
                            {value.override ? <span style={{ color: ACCENT, flexShrink: 0 }} title="sets its own symbol properties">•</span> : null}
                        </div>
                    ))}
                    {values.length > LEGEND_ROWS_COLLAPSED ? (
                        <div style={ROW_STYLE}>
                            <button style={BUTTON_STYLE} onClick={() => setLegendExpanded(expanded => !expanded)}>
                                {legendExpanded ? 'show less' : `show all ${values.length} values`}
                            </button>
                            {legendExpanded && values.length > LEGEND_ROWS_MAX ? <span style={{ opacity: 0.6 }}>first {LEGEND_ROWS_MAX} shown</span> : null}
                        </div>
                    ) : null}
                </div>
            ) : null}

            <div style={ROW_STYLE}>
                <span style={rowTitleStyle}>opacity</span>
                <NumberField min={0} max={100} step={5} value={Math.round(layer.opacity * 100)} title="opacity of the whole layer, applied over the opacities of its symbols" onChange={value => onChange({ opacity: value / 100 })} />
                <span style={{ opacity: 0.6 }}>%</span>
            </div>

            {editing && editing.key === undefined ? (
                <SymbolDialog
                    anchor={editing.anchor}
                    title={layer.field ? `${layer.fileName}: base symbol` : layer.fileName}
                    symbol={baseSymbol}
                    colorsFromScheme={!!layer.field}
                    onChange={changeBase}
                    derivedColor={baseSymbol.type === 'fill' ? {
                        prop: 'outline.color',
                        label: 'from fill',
                        title: layer.field ? "the outline takes the color of each value's fill, lightened" : "the outline takes the fill's color, lightened",
                        checked: baseSymbol.outlineFromFill,
                        onChange: changeOutlineFromFill,
                    } : undefined}
                    onClose={() => setEditing(undefined)}
                />
            ) : null}
            {editing && editedValue ? (
                <SymbolDialog
                    anchor={editing.anchor}
                    title={`${layer.field} ${editedValue.label}`}
                    symbol={editedValue.symbol}
                    derivedColor={editedValue.symbol.type === 'fill' ? { prop: 'outline.color', label: 'from fill', title: "the outline takes the color of the value's fill, lightened", checked: editedValue.symbol.outlineFromFill } : undefined}
                    value={{ override: editedValue.override, onReset: prop => resetValue(editedValue.key, prop) }}
                    onChange={(prop, value) => changeValue(editedValue.key, prop, value)}
                    onClose={() => setEditing(undefined)}
                />
            ) : null}

        </div>
    );

}

export default GeoJsonLayerStyleComponent;
