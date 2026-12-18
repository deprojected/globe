import { Slider } from "@mui/material";
import { useEffect, useMemo, useState } from "react";
import { EclipseUtil, IEclipse } from "../utils/EclipseUtil";
import { FlightUtil } from "../utils/FlightUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { IKeyframeSample } from "../utils/IKeyframe";
import { ISceneSelection } from "../utils/SceneSelectUtil";
import { IStyleState } from "../utils/StyleUtil";
import { useWindLevels, WindUtil } from "../utils/WindUtil";
import { CloudUtil, useCloudIndex } from "../utils/CloudUtil";
import GeoJsonLayerStyleComponent from "./GeoJsonLayerStyleComponent";
import LabelSymbolSwatches from "./LabelSymbolComponent";
import { NumberField } from "./NumberFieldComponent";
import RouteSymbolSwatch from "./RouteSymbolComponent";
import { BUTTON_STYLE, CHECKBOX_STYLE, COLOR_INPUT_STYLE, GROW_INPUT_STYLE, ICON_BUTTON_STYLE, ITEM_STYLE, ROW_STYLE, SLIDER_SX, WARNING_COLOR, toRowTitleStyle } from "./panelStyles";
import { IEclipseItem } from "./types/IEclipseItem";
import { ICloudLayerLook, ILabelLook, IRouteLook, IWindLevelLook, TCloudLayer } from "./types/ISymbology";

export interface IStyleItemsProps {
    /**
     * what a style decides about, the look and visibility of the content are edited here
     */
    state: IStyleState;
    onChange: (change: Partial<IStyleState>) => void;
    /**
     * the color of the particles where a level sets none, by the base (see WindUtil.toTrailColor)
     */
    windAutoColor: number;
    /**
     * what could not be stored in the browser, lost on reload
     */
    unstored: string[];
    /**
     * an eclipse clicked on the globe, chosen here
     */
    selectRequest?: ISceneSelection & { count: number };
    /**
     * set the scene's instant ("go" to an eclipse's peak, to the start of a wind range)
     */
    onApply: (state: Partial<IKeyframeSample>) => void;
    /**
     * true while a keyframe sequence renders, the instant can not be set then
     */
    renderActive: boolean;
}

/**
 * the row titles of the view panel, so the fields line up with those above
 */
const rowTitleStyle = toRowTitleStyle('60px');

type TRouteKind = 'flight' | 'circle' | 'eclipse';

/**
 * the names of the kinds, in the dropdown and in the dialogs' titles, and of their owners, for the leader's "from ..." color
 */
const ROUTE_KINDS: { kind: TRouteKind, name: string, owner: string }[] = [
    { kind: 'flight', name: 'flights', owner: 'flight' },
    { kind: 'circle', name: 'great circles', owner: 'circle' },
    { kind: 'eclipse', name: 'eclipses', owner: 'eclipse' },
];

const WIND_PREFIX = 'wind:';
const WIND_RANGES = 'windRanges';
const CLOUDS = 'clouds';
const LAYER_PREFIX = 'layer:';

/**
 * the list of eclipses runs from this many years before today to this many years after
 */
const ECLIPSE_LIST_YEARS_BACK = 3;
const ECLIPSE_LIST_YEARS_AHEAD = 7;

/**
 * today (the wall clock, not the instant) shifted by whole years, in epoch milliseconds
 */
const toYearsFromToday = (years: number): number => {
    const today = new Date();
    return Date.UTC(today.getUTCFullYear() + years, today.getUTCMonth(), today.getUTCDate());
};

const formatInstant = (instant: number): string => new Date(instant).toISOString().substring(0, 16).replace('T', ' ') + ' UTC';

const formatDuration = (millis: number): string => {
    const minutes = Math.round(millis / 60000);
    return `${Math.floor(minutes / 60)}h ${(minutes % 60).toString().padStart(2, '0')}m`;
};

interface IShownEntry {
    key: string;
    label: string;
    title?: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    /**
     * buttons at the end of the row (i.e. go)
     */
    children?: React.ReactNode;
}

/**
 * the elements of a kind, each shown or not
 */
function ShownRows(props: { entries: IShownEntry[], empty: string }) {
    const { entries, empty } = props;
    if (entries.length === 0) {
        return (
            <div style={ROW_STYLE}>
                <span style={rowTitleStyle}>shown</span>
                <span style={{ opacity: 0.6 }}>{empty}</span>
            </div>
        );
    }
    return (
        <>
            {entries.map((entry, index) => (
                <div key={entry.key} style={ROW_STYLE}>
                    <span style={rowTitleStyle}>{index === 0 ? 'shown' : ''}</span>
                    <label style={{ ...ROW_STYLE, gap: '4px', cursor: 'pointer', minWidth: 0, flex: '1 1 auto' }} title={entry.title ?? entry.label}>
                        <input type="checkbox" style={{ ...CHECKBOX_STYLE, flexShrink: 0 }} checked={entry.checked} onChange={e => entry.onChange(e.target.checked)} />
                        <span style={{ opacity: entry.checked ? 1 : 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{entry.label}</span>
                    </label>
                    {entry.children}
                </div>
            ))}
        </>
    );
}

const toCssColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

interface ILabelRowProps {
    title: string;
    look: ILabelLook;
    onChange: (look: ILabelLook) => void;
    owner?: string;
    ownerColor?: number;
    /**
     * the labels shown, a checkbox before the length, left out for the labels on the ground (each is shown or not in their list)
     */
    shown?: {
        checked: boolean;
        onChange: (shown: boolean) => void;
    };
}

/**
 * the labels of a kind: shown, the length of their leader lines, their text and leader symbols
 */
function LabelRow(props: ILabelRowProps) {
    const { title, look, onChange, owner, ownerColor, shown } = props;
    return (
        <div style={ROW_STYLE}>
            <span style={rowTitleStyle}>label</span>
            {shown ? (
                <input
                    type="checkbox"
                    style={{ ...CHECKBOX_STYLE, flexShrink: 0 }}
                    checked={shown.checked}
                    title={`show the labels of the ${title}`}
                    onChange={e => shown.onChange(e.target.checked)}
                />
            ) : null}
            <NumberField
                min={0}
                step={10}
                value={look.length}
                disabled={shown && !shown.checked}
                title="length of the leader lines, which point away from the surface, in pixels of the exported frame (shorter when seen from above)"
                onChange={length => onChange({ ...look, length })}
            />
            <span style={{ opacity: 0.6 }}>px</span>
            <span style={{ marginLeft: 'auto', display: 'inline-flex' }}>
                <LabelSymbolSwatches
                    title={title}
                    symbols={look.symbols}
                    owner={owner}
                    ownerColor={ownerColor}
                    onChange={symbols => onChange({ ...look, symbols })}
                />
            </span>
        </div>
    );
}

interface IRouteLookProps {
    name: string;
    owner: string;
    look: IRouteLook;
    onChange: (look: IRouteLook) => void;
}

/**
 * the line of all flights, great circles or eclipses, and their labels
 */
function RouteLookRows(props: IRouteLookProps) {
    const { name, owner, look, onChange } = props;
    return (
        <>
            <div style={ROW_STYLE}>
                <span style={rowTitleStyle}>line</span>
                <span style={{ opacity: 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{owner === 'flight' ? 'route and marker' : owner === 'circle' ? 'between the ends, the rest thinner' : 'center line, limits and shadows'}</span>
                <span style={{ marginLeft: 'auto', display: 'inline-flex' }}>
                    <RouteSymbolSwatch title={name} symbol={look.route} onChange={route => onChange({ ...look, route })} />
                </span>
            </div>
            <LabelRow
                title={name}
                look={look.label}
                onChange={label => onChange({ ...look, label })}
                owner={owner}
                ownerColor={look.route.color}
                shown={{ checked: look.labelShown, onChange: labelShown => onChange({ ...look, labelShown }) }}
            />
        </>
    );
}

interface IWindLevelLookProps {
    look: IWindLevelLook;
    /**
     * what the style sets for the level, the rest are the level's defaults
     */
    set: Partial<IWindLevelLook>;
    onChange: (change: Partial<IWindLevelLook>) => void;
    autoColor: number;
}

/**
 * a level of the wind: shown, how its particles look and move
 */
function WindLevelRows(props: IWindLevelLookProps) {
    const { look, set, onChange, autoColor } = props;
    return (
        <>
            <div style={ROW_STYLE}>
                <span style={rowTitleStyle}>shown</span>
                <input
                    type="checkbox"
                    style={CHECKBOX_STYLE}
                    checked={look.shown}
                    title="show the particles of this level, while the range of the instant is shown (see the time ranges above)"
                    onChange={e => onChange({ shown: e.target.checked })}
                />
            </div>
            <div style={ROW_STYLE}>
                <span style={rowTitleStyle}>opacity</span>
                <NumberField
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(look.opacity * 100)}
                    title="opacity of the particles and their trails"
                    onChange={value => onChange({ opacity: value / 100 })}
                />
                <span style={{ opacity: 0.6 }}>%</span>
                <span style={{ ...rowTitleStyle, marginLeft: '8px' }}>advance</span>
                <NumberField
                    min={WindUtil.ADVANCE_MIN * 100}
                    max={WindUtil.ADVANCE_MAX * 100}
                    step={10}
                    value={Math.round(look.advance * 100)}
                    title="how far the particles move per step, 100 % as by default; more gives longer trails and faster motion in videos"
                    onChange={value => onChange({ advance: value / 100 })}
                />
                <span style={{ opacity: 0.6 }}>%</span>
            </div>
            <div style={ROW_STYLE}>
                <span style={rowTitleStyle}>color</span>
                <input
                    type="color"
                    style={COLOR_INPUT_STYLE}
                    title={look.color === undefined ? 'color of the particles, now chosen by the base (dark on bright, white on dark)' : 'color of the particles'}
                    aria-label="wind color"
                    value={toCssColor(look.color ?? autoColor)}
                    onChange={e => onChange({ color: parseInt(e.target.value.substring(1), 16) })}
                />
                {/* the level's default color unless the style sets its own (see WindUtil.DEFAULT_STYLE, FURTHER_STYLE) */}
                {set.color !== undefined ? (
                    <button style={ICON_BUTTON_STYLE} title="back to the default color of the level" onClick={() => onChange({ color: undefined })}>↻</button>
                ) : <span style={{ opacity: 0.6 }}>{look.color === undefined ? 'by the base' : 'default'}</span>}
            </div>
            <div style={ROW_STYLE}>
                <span style={rowTitleStyle}>count</span>
                <Slider
                    size="small"
                    sx={{ ...SLIDER_SX, flexGrow: 1, margin: '0 6px' }}
                    min={WindUtil.PARTICLES_MIN}
                    max={WindUtil.PARTICLES_MAX}
                    step={WindUtil.PARTICLES_MIN}
                    value={look.particles}
                    title="the number of particles"
                    onChange={(_e, value) => onChange({ particles: value as number })}
                />
                <span style={{ opacity: 0.6, minWidth: '36px', textAlign: 'right' }}>{Math.round(look.particles / 1024)}k</span>
            </div>
        </>
    );
}

interface ICloudRowsProps {
    look: Record<TCloudLayer, ICloudLayerLook>;
    onChange: (look: Record<TCloudLayer, ICloudLayerLook>) => void;
}

/**
 * the layers of the clouds, each shown or not, how opaque its full cover is and its color by day
 */
function CloudRows(props: ICloudRowsProps) {
    const { look, onChange } = props;
    return (
        <>
            {CloudUtil.LAYERS.map(({ key, altitude }) => (
                <div key={key} style={ROW_STYLE}>
                    <span style={rowTitleStyle}>{key}</span>
                    <input
                        type="checkbox"
                        style={CHECKBOX_STYLE}
                        checked={look[key].shown}
                        title={`show the ${key} clouds, at about ${(altitude / 1000).toFixed(1)} km, wherever there is data for the instant`}
                        onChange={e => onChange({ ...look, [key]: { ...look[key], shown: e.target.checked } })}
                    />
                    <Slider
                        size="small"
                        sx={{ ...SLIDER_SX, flexGrow: 1, margin: '0 6px' }}
                        min={0}
                        max={100}
                        step={5}
                        value={Math.round(look[key].opacity * 100)}
                        title={`opacity of the ${key} clouds where they cover the sky fully`}
                        onChange={(_e, value) => onChange({ ...look, [key]: { ...look[key], opacity: (value as number) / 100 } })}
                    />
                    <NumberField
                        min={0}
                        max={100}
                        step={5}
                        value={Math.round(look[key].opacity * 100)}
                        title={`opacity of the ${key} clouds where they cover the sky fully`}
                        onChange={value => onChange({ ...look, [key]: { ...look[key], opacity: value / 100 } })}
                    />
                    <span style={{ opacity: 0.6 }}>%</span>
                    <input
                        type="color"
                        style={COLOR_INPUT_STYLE}
                        title={`color of the ${key} clouds by day, at night they are a faint dark grey`}
                        aria-label={`${key} cloud color`}
                        value={toCssColor(look[key].color)}
                        onChange={e => onChange({ ...look, [key]: { ...look[key], color: parseInt(e.target.value.substring(1), 16) } })}
                    />
                </div>
            ))}
        </>
    );
}

/**
 * what of the content is shown and how it looks, part of the style: a dropdown of the kinds of items (flights, labels, great circles, eclipses), the time ranges and levels of the wind, the clouds and the geojson layers, the one chosen is edited below it
 * all items of a kind look the same, the content panel only loads, places and removes them
 *
 * @author deprojected
 * @since 17.12.2026
 */
function StyleItemsComponent(props: IStyleItemsProps) {

    const { state, onChange, windAutoColor, unstored, selectRequest, onApply, renderActive } = props;
    const { symbology, geoJsonLayers, flights, labels, circles, eclipses, windRanges: windRangesShown } = state;

    const [itemKey, setItemKey] = useState<string>('');
    const windLevels = useWindLevels();
    const windRanges = useMemo(() => WindUtil.toAllRanges(windLevels), [windLevels]);
    const cloudIndex = useCloudIndex();

    // the eclipses around today, searched once (a few milliseconds per eclipse), and those stored, also outside that window
    const eclipseCatalog = useMemo(() => EclipseUtil.list(toYearsFromToday(-ECLIPSE_LIST_YEARS_BACK), toYearsFromToday(ECLIPSE_LIST_YEARS_AHEAD)), []);
    const eclipseOptions = useMemo(() => {
        const listed = new Map<string, IEclipse | IEclipseItem>(eclipseCatalog.map(e => [EclipseUtil.toKey(e), e]));
        eclipses.forEach(e => listed.set(EclipseUtil.toKey(e), e));
        return Array.from(listed.values()).sort((a, b) => a.peak - b.peak);
    }, [eclipseCatalog, eclipses]);
    const [eclipseKey, setEclipseKey] = useState<string>('');
    const eclipseChosen = eclipseOptions.find(e => EclipseUtil.toKey(e) === eclipseKey);
    const eclipseStored = eclipses.find(e => EclipseUtil.toKey(e) === eclipseKey);
    /**
     * show or hide an eclipse, one not stored yet is stored once shown, so its path is only built then
     */
    const showEclipse = (eclipse: IEclipse | IEclipseItem, visible: boolean) => {
        const key = EclipseUtil.toKey(eclipse);
        onChange({
            eclipses: eclipses.some(e => EclipseUtil.toKey(e) === key)
                ? eclipses.map(e => EclipseUtil.toKey(e) === key ? { ...e, visible } : e)
                : [...eclipses, { ...EclipseUtil.createItem(eclipse), visible }].sort((a, b) => a.peak - b.peak),
        });
    };

    // an eclipse clicked on the globe is chosen
    useEffect(() => {
        const eclipse = selectRequest?.kind === 'eclipse' ? eclipses.find(e => e.id === selectRequest.id) : undefined;
        if (eclipse) {
            setItemKey('eclipse');
            setEclipseKey(EclipseUtil.toKey(eclipse));
        }
    }, [selectRequest]); // eslint-disable-line react-hooks/exhaustive-deps

    const windLevel = itemKey.startsWith(WIND_PREFIX) ? windLevels.find(index => String(index.level) === itemKey.substring(WIND_PREFIX.length)) : undefined;
    const layer = itemKey.startsWith(LAYER_PREFIX) ? geoJsonLayers.find(l => l.id === itemKey.substring(LAYER_PREFIX.length)) : undefined;
    const routeKind = ROUTE_KINDS.find(k => k.kind === itemKey);
    const windRangesChosen = itemKey === WIND_RANGES && windRanges.length > 0;
    const cloudsChosen = itemKey === CLOUDS && !!cloudIndex;
    // an item that went away (i.e. a layer removed) falls back to none
    const shownKey = routeKind || itemKey === 'label' || windLevel || layer || windRangesChosen || cloudsChosen ? itemKey : '';

    const changeWindLevel = (level: string, change: Partial<IWindLevelLook>) => {
        const merged: Record<string, unknown> = { ...symbology.wind[level], ...change };
        // a value set back to undefined is the level's default again
        Object.keys(change).forEach(key => merged[key] === undefined && delete merged[key]);
        const sanitized = WindUtil.toSanitizedWind({ [level]: merged })[level] ?? {};
        onChange({ symbology: { ...symbology, wind: { ...symbology.wind, [level]: sanitized } } });
    };

    const count = (shown: number, all: number) => `${shown}/${all}`;

    return (
        <div>

            <div style={ROW_STYLE}>
                <span style={rowTitleStyle} title="how the content looks and which of it is shown, all items of a kind look alike">items</span>
                <select
                    style={{ ...GROW_INPUT_STYLE, minWidth: 0 }}
                    value={shownKey}
                    title="choose what to show and how it looks: all flights, labels, great circles or eclipses look the same, the wind by its time ranges and levels, the geodata by its layer"
                    onChange={e => setItemKey(e.target.value)}
                >
                    <option value="">({ROUTE_KINDS.length + 1 + windLevels.length + (cloudIndex ? 1 : 0) + geoJsonLayers.length})</option>
                    <option value="flight">flights ({count(flights.filter(f => f.visible !== false).length, flights.length)})</option>
                    <option value="label">labels ({count(labels.filter(l => l.visible).length, labels.length)})</option>
                    <option value="circle">great circles ({count(circles.filter(c => c.visible).length, circles.length)})</option>
                    <option value="eclipse">eclipses ({eclipses.filter(e => e.visible).length} shown)</option>
                    {windLevels.length > 0 ? (
                        <optgroup label="wind">
                            <option value={WIND_RANGES}>time ranges ({count(windRanges.filter(r => WindUtil.isRangeShown(windRangesShown, r)).length, windRanges.length)})</option>
                            {windLevels.map(index => <option key={index.level} value={`${WIND_PREFIX}${index.level}`}>{`${WindUtil.toLevelLook(symbology.wind, index).shown ? '☑' : '☐'} ${WindUtil.toLevelLabel(index.level)}`}</option>)}
                        </optgroup>
                    ) : null}
                    {cloudIndex ? (
                        <option value={CLOUDS}>clouds ({CloudUtil.LAYERS.filter(({ key }) => symbology.cloud[key].shown).length}/{CloudUtil.LAYERS.length} layers)</option>
                    ) : null}
                    {geoJsonLayers.length > 0 ? (
                        <optgroup label="geodata">
                            {geoJsonLayers.map(l => <option key={l.id} value={`${LAYER_PREFIX}${l.id}`}>{`${l.visible ? '☑' : '☐'} ${l.fileName}`}</option>)}
                        </optgroup>
                    ) : null}
                </select>
            </div>

            {routeKind ? (
                <div style={ITEM_STYLE}>
                    <RouteLookRows
                        name={routeKind.name}
                        owner={routeKind.owner}
                        look={symbology[routeKind.kind]}
                        onChange={look => onChange({ symbology: { ...symbology, [routeKind.kind]: { ...symbology[routeKind.kind], ...look } } })}
                    />
                    {routeKind.kind === 'eclipse' ? (
                        <div style={ROW_STYLE}>
                            <span style={rowTitleStyle}>position</span>
                            <NumberField
                                min={0}
                                max={100}
                                step={1}
                                value={symbology.eclipse.position}
                                disabled={!symbology.eclipse.labelShown}
                                title="where the leader line of a solar eclipse's label attaches, in percent of the center line's length (lunar eclipses have no label)"
                                onChange={position => onChange({ symbology: { ...symbology, eclipse: { ...symbology.eclipse, position } } })}
                            />
                            <span style={{ opacity: 0.6 }}>%</span>
                        </div>
                    ) : null}
                    {routeKind.kind === 'flight' ? (
                        <ShownRows
                            empty="none, drop a kml in content"
                            entries={flights.map(f => ({
                                key: f.id,
                                label: `${FlightUtil.toListText(f)} ${f.route ?? ''}`.trim(),
                                checked: f.visible !== false,
                                onChange: visible => onChange({ flights: flights.map(o => o.id === f.id ? { ...o, visible } : o) }),
                            }))}
                        />
                    ) : null}
                    {routeKind.kind === 'circle' ? (
                        <ShownRows
                            empty="none, place one in content"
                            entries={circles.map(c => ({
                                key: c.id,
                                label: `${c.from.text} – ${c.to.text}`,
                                title: `${c.from.text} – ${c.to.text}, ${Math.round(GreatCircleUtil.toDistanceKm(c.from, c.to)).toLocaleString('en-US')} km`,
                                checked: c.visible,
                                onChange: visible => onChange({ circles: circles.map(o => o.id === c.id ? { ...o, visible } : o) }),
                            }))}
                        />
                    ) : null}
                    {routeKind.kind === 'eclipse' ? (
                        <>
                            <div style={ROW_STYLE}>
                                <span style={rowTitleStyle}>shown</span>
                                <input
                                    type="checkbox"
                                    style={{ ...CHECKBOX_STYLE, flexShrink: 0 }}
                                    checked={!!eclipseStored?.visible}
                                    disabled={!eclipseChosen}
                                    title={eclipseChosen?.body === 'lunar' ? 'show the track of the place where the moon stands overhead during the eclipse' : 'show the center line, the limits, the shadows and the label'}
                                    onChange={e => eclipseChosen && showEclipse(eclipseChosen, e.target.checked)}
                                />
                                <select
                                    style={{ ...GROW_INPUT_STYLE, minWidth: 0 }}
                                    value={eclipseChosen ? eclipseKey : ''}
                                    title={`total and annular solar eclipses (with a path on the ground) and lunar eclipses from ${ECLIPSE_LIST_YEARS_BACK} years ago to ${ECLIPSE_LIST_YEARS_AHEAD} years ahead, and those shown before, choose one to show it`}
                                    onChange={e => setEclipseKey(e.target.value)}
                                >
                                    <option value="">({eclipseOptions.length})</option>
                                    {eclipseOptions.map(e => {
                                        const stored = eclipses.find(o => EclipseUtil.toKey(o) === EclipseUtil.toKey(e));
                                        return <option key={EclipseUtil.toKey(e)} value={EclipseUtil.toKey(e)}>{`${stored?.visible ? '☑' : '☐'} ${formatInstant(e.peak).substring(0, 10)} ${EclipseUtil.toLabel(e)}`}</option>;
                                    })}
                                </select>
                                <button style={BUTTON_STYLE} disabled={!eclipseChosen || renderActive} title="set the instant to the greatest eclipse" onClick={() => eclipseChosen && onApply({ instant: eclipseChosen.peak })}>go</button>
                                <button
                                    style={ICON_BUTTON_STYLE}
                                    disabled={!eclipseStored}
                                    title="forget this eclipse: hidden, its keyframes removed"
                                    onClick={() => onChange({ eclipses: eclipses.filter(e => e !== eclipseStored) })}
                                >↻</button>
                            </div>
                            {eclipseChosen?.body === 'lunar' ? (
                                <div style={ROW_STYLE}>
                                    <span style={rowTitleStyle}>track</span>
                                    <span style={{ opacity: 0.6 }} title="from entering to leaving the earth's half shadow">{(() => {
                                        const { start, end } = EclipseUtil.toLunarSpan(eclipseChosen.peak);
                                        return formatDuration(end - start);
                                    })()}</span>
                                </div>
                            ) : null}
                        </>
                    ) : null}
                </div>
            ) : null}

            {shownKey === 'label' ? (
                <div style={ITEM_STYLE}>
                    <LabelRow title="labels" look={symbology.label} onChange={label => onChange({ symbology: { ...symbology, label } })} />
                    <ShownRows
                        empty="none, place one in content"
                        entries={labels.map(l => ({
                            key: l.id,
                            label: l.text || GroundLabelUtil.formatCoordinates(l.lon, l.lat),
                            checked: l.visible,
                            onChange: visible => onChange({ labels: labels.map(o => o.id === l.id ? { ...o, visible } : o) }),
                        }))}
                    />
                </div>
            ) : null}

            {windRangesChosen ? (
                <div style={ITEM_STYLE}>
                    <ShownRows
                        empty=""
                        entries={windRanges.map(range => ({
                            key: range.key,
                            label: `${formatInstant(range.start).substring(0, 16)} – ${formatInstant(range.end)}`,
                            title: `${range.steps} ${range.steps === 1 ? 'step' : 'steps'}, the particles of the levels shown while the instant is in this range`,
                            checked: WindUtil.isRangeShown(windRangesShown, range),
                            onChange: shown => onChange({ windRanges: WindUtil.toShownRanges(windRangesShown, range, shown) }),
                            children: <button style={BUTTON_STYLE} disabled={renderActive} title="set the instant to the start of the range" onClick={() => onApply({ instant: range.start })}>go</button>,
                        }))}
                    />
                </div>
            ) : null}

            {windLevel ? (
                <div style={ITEM_STYLE}>
                    <WindLevelRows
                        look={WindUtil.toLevelLook(symbology.wind, windLevel)}
                        set={symbology.wind[String(windLevel.level)] ?? {}}
                        onChange={change => changeWindLevel(String(windLevel.level), change)}
                        autoColor={windAutoColor}
                    />
                </div>
            ) : null}

            {cloudsChosen ? (
                <div style={ITEM_STYLE}>
                    <CloudRows look={symbology.cloud} onChange={cloud => onChange({ symbology: { ...symbology, cloud } })} />
                </div>
            ) : null}

            {layer ? (
                <GeoJsonLayerStyleComponent
                    key={layer.id}
                    layer={layer}
                    onChange={change => onChange({ geoJsonLayers: geoJsonLayers.map(l => l.id === layer.id ? { ...l, ...change } : l) })}
                />
            ) : null}

            {unstored.map(what => <div key={what} style={{ color: WARNING_COLOR }}>browser storage full, {what} shown will be lost on reload</div>)}

        </div>
    );

}

export default StyleItemsComponent;
