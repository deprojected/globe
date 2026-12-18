import { useMemo, useState } from "react";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { SymbolUtil, TSymbolProp, TSymbolValue } from "../utils/SymbolUtil";
import { Box, Button, IconButton, Switch } from "@mui/material";
import { FONT_FAMILY } from "../utils/FontUtil";
import { PANEL_BORDER, PANEL_DIVIDER, PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { ResetIcon } from "./PanelIcons";
import { PANE_LABEL_COLOR, PaneLabel, PaneNumberField, PanePercentRow, PaneRow, PaneSection, PaneSelect, PaneToggleChip } from "./PaneUi";
import { SymbolDialog, SymbolSwatch } from "./SymbolComponent";
import { IGeoJsonLayer, TColorScheme } from "./types/IGeoJsonLayer";
import { ACCENT } from "./panelStyles";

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
 * the page of a geojson layer in the style (its eye is in the page's head): its symbology (a base symbol, or unique values of a field, each with its own symbol), its names (label field, order, the names on the ground) and the layer's opacity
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
        <Box>

            <PaneRow>
                <Box component="span" sx={{ flex: 1, minWidth: 0, color: PANEL_TEXT_DIM, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={summary}>{summary}</Box>
                {layer.builtIn ? (
                    // the look the layer comes with
                    <IconButton aria-label="default look" title={`the default look of ${layer.fileName} again`} onClick={() => onChange(GeoJsonLayerUtil.builtInStyle(layer.builtIn!))}><ResetIcon fontSize="small" /></IconButton>
                ) : null}
            </PaneRow>

            <PaneSection title="symbol" />
            <PaneRow>
                <PaneLabel title="one symbol for all features, or a symbol for every distinct value of a field">by</PaneLabel>
                <PaneSelect
                    value={layer.field ?? ''}
                    aria-label="symbol by field"
                    title="one symbol for all features, or a symbol for every distinct value of a field (each value's color from the scheme, the rest from the base symbol, unless the value sets it)"
                    // overrides and period belong to the values of the previous field
                    onChange={e => onChange({ field: e.target.value || undefined, overrides: {}, period: undefined })}
                >
                    <option value="">single symbol</option>
                    {fields.map(field => <option key={field} value={field}>{field}</option>)}
                </PaneSelect>
                <SymbolSwatch
                    symbol={baseSymbol}
                    active={!!editing && editing.key === undefined}
                    title={layer.field ? `base symbol: what all values share, unless a value sets its own (the colors come from the scheme)` : `${symbolName} symbol of all features`}
                    onClick={anchor => toggleEditing(undefined, anchor)}
                />
            </PaneRow>
            {layer.field ? (
                <>
                    <PaneRow>
                        <PaneLabel>scheme</PaneLabel>
                        <PaneSelect
                            value={layer.scheme}
                            aria-label="color scheme"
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
                        </PaneSelect>
                    </PaneRow>
                    {GeoJsonLayerUtil.isContinuous(layer.scheme) ? (
                        <>
                            <PaneRow>
                                <Box sx={{ flex: 1, height: 14, borderRadius: '4px', border: `1px solid ${PANEL_BORDER}`, background: GeoJsonLayerUtil.toCssGradient(layer.scheme, layer.reversed) }} />
                                <PaneToggleChip label="reverse" title="run the ramp the other way" on={layer.reversed} onToggle={() => onChange({ reversed: !layer.reversed })} />
                            </PaneRow>
                            <Box sx={{ display: 'flex', gap: '8px', color: PANEL_TEXT_DIM, fontFamily: FONT_FAMILY, fontSize: '12px', mt: '-8px', pr: '96px' }}>
                                <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rampEnds[0]}</Box>
                                <Box component="span" sx={{ ml: 'auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rampEnds[1]}</Box>
                            </Box>
                            {cyclic && range ? (
                                <PaneRow>
                                    <PaneLabel title="the values one full turn of the ramp covers, values this far apart get the same color (i.e. 24 for time zones in hours, 360 for directions in degrees)">period</PaneLabel>
                                    <PaneNumberField
                                        label="period of the ramp"
                                        min={0}
                                        step={0.000001}
                                        value={layer.period ?? Number(period.toPrecision(6))}
                                        onChange={value => onChange({ period: value > 0 ? value : undefined })}
                                    />
                                    {layer.period !== undefined ? (
                                        <Button title="one turn over the field's range again" onClick={() => onChange({ period: undefined })}>range</Button>
                                    ) : <Box component="span" sx={{ color: PANEL_TEXT_DIM }}>the field's range</Box>}
                                </PaneRow>
                            ) : null}
                        </>
                    ) : null}
                    <Box sx={{ mt: '4px' }}>
                        {shownValues.map(value => (
                            <Box key={value.key} sx={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: 48, borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
                                <SymbolSwatch
                                    symbol={value.symbol}
                                    active={editing?.key === value.key}
                                    title={`${symbolName} symbol of ${value.label}${value.override ? ' (sets its own properties)' : ''}`}
                                    onClick={anchor => toggleEditing(value.key, anchor)}
                                />
                                <Box component="span" sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontStyle: value.key === '' ? 'italic' : undefined }} title={value.label}>{value.label}</Box>
                                {value.override ? <Box component="span" sx={{ color: ACCENT, flex: 'none', pr: '8px' }} title="sets its own symbol properties">●</Box> : null}
                            </Box>
                        ))}
                        {values.length > LEGEND_ROWS_COLLAPSED ? (
                            <PaneRow>
                                <Button onClick={() => setLegendExpanded(expanded => !expanded)}>
                                    {legendExpanded ? 'show less' : `show all ${values.length} values`}
                                </Button>
                                {legendExpanded && values.length > LEGEND_ROWS_MAX ? <Box component="span" sx={{ color: PANEL_TEXT_DIM }}>first {LEGEND_ROWS_MAX} shown</Box> : null}
                            </PaneRow>
                        ) : null}
                    </Box>
                </>
            ) : null}

            <PaneSection title="names" />
            <PaneRow>
                <PaneLabel title="the field that names a feature when a label is placed on it, none to leave the layer out (layers are searched top down, the first feature within a few pixels gives the label)">field</PaneLabel>
                <PaneSelect
                    value={layer.labelField ?? ''}
                    aria-label="name field"
                    title="the field that names a feature when a label is placed on it, none to leave the layer out (layers are searched top down, the first feature within a few pixels gives the label)"
                    onChange={e => onChange({ labelField: e.target.value || undefined })}
                >
                    <option value="">none</option>
                    {/* a built-in layer's field is listed before its features are loaded */}
                    {(layer.labelField && !fields.includes(layer.labelField) ? [layer.labelField, ...fields] : fields).map(field => <option key={field} value={field}>{field}</option>)}
                </PaneSelect>
            </PaneRow>
            <PaneRow>
                <Box component="label" htmlFor={`names-shown-${layer.id}`} sx={{ flex: 1, cursor: layer.labelField ? 'pointer' : 'default', color: layer.labelField ? PANE_LABEL_COLOR : PANEL_TEXT_DIM }} title={layer.labelField ? `show the names (${layer.labelField}) on the ground, like printed on a globe (names that would overlap one of a layer higher in the list are left out)` : 'choose a field to show names on the ground'}>on the ground</Box>
                <Switch id={`names-shown-${layer.id}`} checked={layer.areaLabels.shown} disabled={!layer.labelField} onChange={e => onChange({ areaLabels: { ...layer.areaLabels, shown: e.target.checked } })} />
                {/* the names of the features on the ground, from the label field */}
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
            </PaneRow>
            {kind !== 'polygon' ? (
                // the order the names are placed in (polygons go by their area)
                <PaneRow>
                    <PaneLabel title="the numeric field whose values decide which names are placed first, where they would overlap">rank</PaneLabel>
                    <PaneSelect
                        value={layer.labelRank?.field ?? ''}
                        aria-label="rank field"
                        title={`the numeric field whose values decide which names are placed first, where they would overlap (none: ${kind === 'point' ? 'in the order of the features' : 'the longer lines first'})`}
                        onChange={e => onChange({ labelRank: e.target.value ? { field: e.target.value, descending: layer.labelRank?.descending ?? true } : undefined })}
                    >
                        <option value="">none</option>
                        {/* a built-in layer's field is listed before its features are loaded */}
                        {(layer.labelRank && !numericFields.includes(layer.labelRank.field) ? [layer.labelRank.field, ...numericFields] : numericFields).map(field => <option key={field} value={field}>{field}</option>)}
                    </PaneSelect>
                    <IconButton
                        aria-label={layer.labelRank?.descending === false ? 'lowest first' : 'highest first'}
                        disabled={!layer.labelRank}
                        title={layer.labelRank?.descending === false ? 'the lowest values first (i.e. a scale rank), click for the highest first' : 'the highest values first (i.e. a population), click for the lowest first'}
                        onClick={() => layer.labelRank && onChange({ labelRank: { ...layer.labelRank, descending: !layer.labelRank.descending } })}
                    >{layer.labelRank?.descending === false ? '↑' : '↓'}</IconButton>
                </PaneRow>
            ) : null}

            <PaneSection title="layer" />
            <PanePercentRow label="opacity" title="opacity of the whole layer, applied over the opacities of its symbols" value={layer.opacity} onChange={opacity => onChange({ opacity })} />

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

        </Box>
    );

}

export default GeoJsonLayerStyleComponent;
