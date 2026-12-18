import { Box, Button, IconButton, Switch } from "@mui/material";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { CloudUtil, useCloudIndex } from "../utils/CloudUtil";
import { EclipseUtil, IEclipse } from "../utils/EclipseUtil";
import { FONT_FAMILY } from "../utils/FontUtil";
import { FlightUtil } from "../utils/FlightUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { IKeyframeSample } from "../utils/IKeyframe";
import { ISceneSelection } from "../utils/SceneSelectUtil";
import { IStyleState } from "../utils/StyleUtil";
import { PANEL_DIVIDER, PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { useWindLevels, WindUtil } from "../utils/WindUtil";
import GeoJsonLayerStyleComponent from "./GeoJsonLayerStyleComponent";
import LabelSymbolSwatches from "./LabelSymbolComponent";
import { BackIcon, ResetIcon } from "./PanelIcons";
import { PaneColor, PaneEye, PaneGroupHead, PaneItemRow, PaneLabel, PaneNote, PaneNumberField, PanePercentRow, PaneRow, PaneSection, PaneSelect, PaneSlider } from "./PaneUi";
import RouteSymbolSwatch from "./RouteSymbolComponent";
import { WARNING_COLOR } from "./panelStyles";
import { IEclipseItem } from "./types/IEclipseItem";
import { ILayerSettings } from "./types/ILayerSettings";
import { ICloudLayerLook, ILabelLook, IRouteLook, IWindLevelLook, TCloudLayer } from "./types/ISymbology";

export interface IStyleItemsProps {
    /**
     * what a style decides about, the look and visibility of the content are edited here
     */
    state: IStyleState;
    onChange: (change: Partial<IStyleState>) => void;
    /**
     * the display settings, whether the wind is switched on is noted at its group
     */
    layers: ILayerSettings;
    /**
     * the color of the particles where a level sets none, by the base (see WindUtil.toTrailColor)
     */
    windAutoColor: number;
    /**
     * what could not be stored in the browser, lost on reload
     */
    unstored: string[];
    /**
     * an eclipse clicked on the globe, its page opens with it chosen
     */
    selectRequest?: ISceneSelection & { count: number };
    /**
     * shown above the list, not above a page (the display settings)
     */
    listHead?: ReactNode;
    /**
     * set the scene's instant ("go" to an eclipse's peak)
     */
    onApply: (state: Partial<IKeyframeSample>) => void;
    /**
     * true while a keyframe sequence renders, the instant can not be set then
     */
    renderActive: boolean;
}

type TRouteKind = 'flight' | 'circle' | 'eclipse';

/**
 * the names of the kinds, in the list and in the dialogs' titles, and of their owners, for the leader's "from ..." color
 */
const ROUTE_KINDS: { kind: TRouteKind, name: string, owner: string, line: string }[] = [
    { kind: 'flight', name: 'flights', owner: 'flight', line: 'route and marker' },
    { kind: 'circle', name: 'great circles', owner: 'circle', line: 'between the ends, the rest thinner' },
    { kind: 'eclipse', name: 'eclipses', owner: 'eclipse', line: 'center line, limits and shadows' },
];

/**
 * the page open in place of the list, undefined for the list
 */
type TPage =
    | { kind: 'route', route: TRouteKind }
    | { kind: 'label' }
    | { kind: 'wind', level: string }
    | { kind: 'cloud', layer: TCloudLayer }
    | { kind: 'geo', id: string };

type TGroup = 'wind' | 'clouds' | 'geo';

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

const count = (shown: number, all: number) => `${shown} / ${all}`;

/**
 * the head of a page: back to the list, where the item belongs, its name, and an eye where it is shown or not
 */
function PageHead(props: { crumb: string, name: string, onBack: () => void, eye?: { shown: boolean, onToggle: () => void } }) {
    const { crumb, name, onBack, eye } = props;
    // a page opened from far down the list starts at its top
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        // in braces: browsers may return a promise from scrollIntoView, which react would take for a clean-up
        ref.current?.scrollIntoView({ block: 'nearest' });
    }, []);
    return (
        <Box ref={ref} sx={{ display: 'flex', alignItems: 'center', gap: '10px', py: '10px', borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
            <IconButton aria-label="back to the items" title="back to the items" onClick={onBack}><BackIcon fontSize="small" /></IconButton>
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ fontSize: '12px', color: PANEL_TEXT_DIM }}>{crumb}</Box>
                <Box sx={{ fontSize: '17px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</Box>
            </Box>
            {eye ? <PaneEye shown={eye.shown} label={name} onToggle={eye.onToggle} /> : null}
        </Box>
    );
}

/**
 * the labels of a kind: shown (unless always, as the labels on the ground), the length of their leader lines, their text and leader symbols
 */
function LabelLookRows(props: { title: string, look: ILabelLook, onChange: (look: ILabelLook) => void, owner?: string, ownerColor?: number, shown?: { checked: boolean, onChange: (shown: boolean) => void } }) {
    const { title, look, onChange, owner, ownerColor, shown } = props;
    return (
        <>
            {shown ? (
                <PaneRow>
                    <Box component="label" htmlFor={`label-shown-${title}`} sx={{ flex: 1, cursor: 'pointer' }}>labels shown</Box>
                    <Switch id={`label-shown-${title}`} checked={shown.checked} onChange={e => shown.onChange(e.target.checked)} />
                </PaneRow>
            ) : null}
            <PaneRow>
                <PaneLabel title="length of the leader lines, which point away from the surface, in pixels of the exported frame (shorter when seen from above)">leader</PaneLabel>
                <PaneNumberField label="length of the leader lines in pixels" min={0} step={10} value={look.length} disabled={shown && !shown.checked} onChange={length => onChange({ ...look, length })} />
                <Box component="span" sx={{ color: PANEL_TEXT_DIM }}>px</Box>
            </PaneRow>
            <PaneRow>
                <PaneLabel title="the symbols of the text and the leader line">symbols</PaneLabel>
                <LabelSymbolSwatches title={title} symbols={look.symbols} owner={owner} ownerColor={ownerColor} onChange={symbols => onChange({ ...look, symbols })} />
            </PaneRow>
        </>
    );
}

/**
 * the line of all flights, great circles or eclipses, and their labels
 */
function RouteLookRows(props: { name: string, owner: string, line: string, look: IRouteLook, onChange: (look: IRouteLook) => void }) {
    const { name, owner, line, look, onChange } = props;
    return (
        <>
            <PaneSection title="line" />
            <PaneRow>
                <Box component="span" sx={{ flex: 1, color: PANEL_TEXT_DIM, fontSize: '13px' }}>{line}</Box>
                <RouteSymbolSwatch title={name} symbol={look.route} onChange={route => onChange({ ...look, route })} />
            </PaneRow>
            <PaneSection title="label" />
            <LabelLookRows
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

/**
 * a level of the wind: how its particles look and move
 */
function WindLevelRows(props: { look: IWindLevelLook, set: Partial<IWindLevelLook>, onChange: (change: Partial<IWindLevelLook>) => void, autoColor: number }) {
    const { look, set, onChange, autoColor } = props;
    return (
        <>
            <PaneSection title="look" />
            <PanePercentRow label="opacity" title="opacity of the particles and their trails" value={look.opacity} step={1} onChange={opacity => onChange({ opacity })} />
            <PaneRow>
                <PaneLabel>color</PaneLabel>
                <PaneColor
                    label="wind color"
                    title={look.color === undefined ? 'color of the particles, now chosen by the base (dark on bright, white on dark)' : 'color of the particles'}
                    value={look.color ?? autoColor}
                    onChange={color => onChange({ color })}
                />
                {/* the level's default color unless the style sets its own (see WindUtil.DEFAULT_STYLE, FURTHER_STYLE) */}
                {set.color !== undefined ? (
                    <IconButton aria-label="back to the default color of the level" title="back to the default color of the level" onClick={() => onChange({ color: undefined })}><ResetIcon fontSize="small" /></IconButton>
                ) : <Box component="span" sx={{ color: PANEL_TEXT_DIM }}>{look.color === undefined ? 'by the base' : 'default'}</Box>}
            </PaneRow>
            <PaneSection title="particles" />
            <PaneRow>
                <PaneLabel title="the number of particles">count</PaneLabel>
                <PaneSlider
                    min={WindUtil.PARTICLES_MIN}
                    max={WindUtil.PARTICLES_MAX}
                    step={WindUtil.PARTICLES_MIN}
                    value={look.particles}
                    aria-label="count"
                    onChange={(_e, value) => onChange({ particles: value as number })}
                />
                <Box component="span" sx={{ fontFamily: FONT_FAMILY, width: 52, textAlign: 'right', color: PANEL_TEXT_DIM }}>{Math.round(look.particles / 1024)}k</Box>
            </PaneRow>
            <PaneRow>
                <PaneLabel title="how far the particles move per step, 100 % as by default; more gives longer trails and faster motion in videos">advance</PaneLabel>
                <PaneSlider
                    min={WindUtil.ADVANCE_MIN * 100}
                    max={WindUtil.ADVANCE_MAX * 100}
                    step={10}
                    value={Math.round(look.advance * 100)}
                    aria-label="advance"
                    onChange={(_e, value) => onChange({ advance: (value as number) / 100 })}
                />
                <PaneNumberField label="advance in percent" min={WindUtil.ADVANCE_MIN * 100} max={WindUtil.ADVANCE_MAX * 100} step={10} value={Math.round(look.advance * 100)} width={64} onChange={value => onChange({ advance: value / 100 })} />
                <Box component="span" sx={{ color: PANEL_TEXT_DIM, width: 12 }}>%</Box>
            </PaneRow>
        </>
    );
}

/**
 * a layer of the clouds: how opaque its full cover is and its color by day
 */
function CloudLayerRows(props: { name: string, look: ICloudLayerLook, onChange: (look: ICloudLayerLook) => void }) {
    const { name, look, onChange } = props;
    return (
        <>
            <PaneSection title="look" />
            <PanePercentRow label="opacity" title={`opacity of the ${name} clouds where they cover the sky fully`} value={look.opacity} onChange={opacity => onChange({ ...look, opacity })} />
            <PaneRow>
                <PaneLabel>color</PaneLabel>
                <PaneColor label={`${name} cloud color`} title={`color of the ${name} clouds by day, at night they are a faint dark grey`} value={look.color} onChange={color => onChange({ ...look, color })} />
                <Box component="span" sx={{ color: PANEL_TEXT_DIM, fontSize: '13px' }}>by day, a faint grey at night</Box>
            </PaneRow>
        </>
    );
}

/**
 * the elements of a kind, each with an eye
 */
function EachRows(props: { empty: string, entries: { key: string, label: string, shown: boolean, onToggle: () => void, children?: ReactNode }[] }) {
    const { empty, entries } = props;
    return (
        <>
            <PaneSection title="each one" />
            {entries.length === 0 ? <PaneNote>{empty}</PaneNote> : entries.map(entry => (
                <PaneItemRow key={entry.key} label={entry.label} shown={entry.shown} onToggle={entry.onToggle}>{entry.children}</PaneItemRow>
            ))}
        </>
    );
}

/**
 * what of the content is shown and how it looks, part of the style: a list of the kinds of items (flights, labels, great circles, eclipses) and groups that fold for the levels of the wind, the layers of the clouds and the geojson layers, each with an eye where it can be shown or hidden
 * an item opens its own page in place of the list, all items of a kind look the same, the content tab only loads, places and removes them
 *
 * @author deprojected
 * @since 17.12.2026
 */
function StyleItemsComponent(props: IStyleItemsProps) {

    const { state, onChange, layers, windAutoColor, unstored, listHead, selectRequest, onApply, renderActive } = props;
    const { symbology, geoJsonLayers, flights, labels, circles, eclipses } = state;

    const [page, setPage] = useState<TPage | undefined>(undefined);
    const [groups, setGroups] = useState<Record<TGroup, boolean>>({ wind: false, clouds: false, geo: false });
    const toggleGroup = (group: TGroup) => setGroups(prev => ({ ...prev, [group]: !prev[group] }));

    const windLevels = useWindLevels();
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

    // an eclipse clicked on the globe opens the page of the eclipses with it chosen
    useEffect(() => {
        const eclipse = selectRequest?.kind === 'eclipse' ? eclipses.find(e => e.id === selectRequest.id) : undefined;
        if (eclipse) {
            setPage({ kind: 'route', route: 'eclipse' });
            setEclipseKey(EclipseUtil.toKey(eclipse));
        }
    }, [selectRequest]); // eslint-disable-line react-hooks/exhaustive-deps

    const changeWindLevel = (level: string, change: Partial<IWindLevelLook>) => {
        const merged: Record<string, unknown> = { ...symbology.wind[level], ...change };
        // a value set back to undefined is the level's default again
        Object.keys(change).forEach(key => merged[key] === undefined && delete merged[key]);
        const sanitized = WindUtil.toSanitizedWind({ [level]: merged })[level] ?? {};
        onChange({ symbology: { ...symbology, wind: { ...symbology.wind, [level]: sanitized } } });
    };
    const changeCloud = (layer: TCloudLayer, look: ICloudLayerLook) => onChange({ symbology: { ...symbology, cloud: { ...symbology.cloud, [layer]: look } } });
    const toggleLayer = (id: string) => onChange({ geoJsonLayers: geoJsonLayers.map(l => l.id === id ? { ...l, visible: !l.visible } : l) });

    /**
     * all elements of a kind shown or hidden: hidden if any is shown, else all shown
     */
    const kinds = {
        flight: {
            shown: flights.filter(f => f.visible !== false).length, all: flights.length,
            toggle: () => {
                const visible = !flights.some(f => f.visible !== false);
                onChange({ flights: flights.map(f => ({ ...f, visible })) });
            },
        },
        label: {
            shown: labels.filter(l => l.visible).length, all: labels.length,
            toggle: () => {
                const visible = !labels.some(l => l.visible);
                onChange({ labels: labels.map(l => ({ ...l, visible })) });
            },
        },
        circle: {
            shown: circles.filter(c => c.visible).length, all: circles.length,
            toggle: () => {
                const visible = !circles.some(c => c.visible);
                onChange({ circles: circles.map(c => ({ ...c, visible })) });
            },
        },
    };

    // a page whose item went away (i.e. a layer removed) falls back to the list
    const windLevel = page?.kind === 'wind' ? windLevels.find(index => String(index.level) === page.level) : undefined;
    const cloudLayer = page?.kind === 'cloud' && cloudIndex ? CloudUtil.LAYERS.find(l => l.key === page.layer) : undefined;
    const geoLayer = page?.kind === 'geo' ? geoJsonLayers.find(l => l.id === page.id) : undefined;
    const routeKind = page?.kind === 'route' ? ROUTE_KINDS.find(k => k.kind === page.route) : undefined;
    const back = () => setPage(undefined);

    const warnings = unstored.map(what => <Box key={what} sx={{ color: WARNING_COLOR, mt: 1 }}>browser storage full, {what} shown will be lost on reload</Box>);

    if (routeKind) {
        const look = symbology[routeKind.kind];
        const setLook = (change: IRouteLook) => onChange({ symbology: { ...symbology, [routeKind.kind]: { ...look, ...change } } });
        const kindToggle = routeKind.kind === 'eclipse' ? undefined : kinds[routeKind.kind];
        return (
            <Box>
                <PageHead crumb="style › items" name={routeKind.name} onBack={back} eye={kindToggle && kindToggle.all > 0 ? { shown: kindToggle.shown > 0, onToggle: kindToggle.toggle } : undefined} />
                <RouteLookRows name={routeKind.name} owner={routeKind.owner} line={routeKind.line} look={look} onChange={setLook} />
                {routeKind.kind === 'eclipse' ? (
                    <PaneRow>
                        <PaneLabel title="where the leader line of a solar eclipse's label attaches, in percent of the center line's length (lunar eclipses have no label)">position</PaneLabel>
                        <PaneNumberField label="position of the label in percent of the center line" min={0} max={100} step={1} value={symbology.eclipse.position} disabled={!symbology.eclipse.labelShown} onChange={position => onChange({ symbology: { ...symbology, eclipse: { ...symbology.eclipse, position } } })} />
                        <Box component="span" sx={{ color: PANEL_TEXT_DIM }}>%</Box>
                    </PaneRow>
                ) : null}
                {routeKind.kind === 'flight' ? (
                    <EachRows
                        empty="none yet, drop a FlightAware .kml in content"
                        entries={flights.map(f => ({
                            key: f.id,
                            label: `${FlightUtil.toListText(f)} ${f.route ?? ''}`.trim(),
                            shown: f.visible !== false,
                            onToggle: () => onChange({ flights: flights.map(o => o.id === f.id ? { ...o, visible: f.visible === false } : o) }),
                        }))}
                    />
                ) : null}
                {routeKind.kind === 'circle' ? (
                    <EachRows
                        empty="none yet, place one in content"
                        entries={circles.map(c => ({
                            key: c.id,
                            label: `${c.from.text} – ${c.to.text} · ${Math.round(GreatCircleUtil.toDistanceKm(c.from, c.to)).toLocaleString('en-US')} km`,
                            shown: c.visible,
                            onToggle: () => onChange({ circles: circles.map(o => o.id === c.id ? { ...o, visible: !c.visible } : o) }),
                        }))}
                    />
                ) : null}
                {routeKind.kind === 'eclipse' ? (
                    <>
                        {/* moves to the content tab with its next rebuild */}
                        <PaneSection title="shown" />
                        <PaneRow gap="6px">
                            <PaneSelect
                                value={eclipseChosen ? eclipseKey : ''}
                                title={`total and annular solar eclipses (with a path on the ground) and lunar eclipses from ${ECLIPSE_LIST_YEARS_BACK} years ago to ${ECLIPSE_LIST_YEARS_AHEAD} years ahead, and those shown before`}
                                aria-label="eclipse"
                                onChange={e => setEclipseKey(e.target.value)}
                            >
                                <option value="">choose one ({eclipseOptions.length})</option>
                                {eclipseOptions.map(e => {
                                    const stored = eclipses.find(o => EclipseUtil.toKey(o) === EclipseUtil.toKey(e));
                                    return <option key={EclipseUtil.toKey(e)} value={EclipseUtil.toKey(e)}>{`${stored?.visible ? '● ' : ''}${formatInstant(e.peak).substring(0, 10)} ${EclipseUtil.toLabel(e)}`}</option>;
                                })}
                            </PaneSelect>
                        </PaneRow>
                        {eclipseChosen?.body === 'lunar' ? (
                            <PaneNote>The track from entering to leaving the earth's half shadow: {(() => {
                                const { start, end } = EclipseUtil.toLunarSpan(eclipseChosen.peak);
                                return formatDuration(end - start);
                            })()}</PaneNote>
                        ) : null}
                        <EachRows
                            empty="none shown yet, choose one above"
                            entries={eclipses.map(e => ({
                                key: EclipseUtil.toKey(e),
                                label: `${formatInstant(e.peak).substring(0, 10)} ${EclipseUtil.toLabel(e)}`,
                                shown: e.visible,
                                onToggle: () => showEclipse(e, !e.visible),
                                children: (
                                    <>
                                        <Button sx={{ minHeight: 36 }} disabled={renderActive} title="set the instant to the greatest eclipse" onClick={() => onApply({ instant: e.peak })}>go</Button>
                                        <IconButton aria-label="forget this eclipse" title="forget this eclipse: hidden, its keyframes removed" onClick={() => onChange({ eclipses: eclipses.filter(o => o !== e) })}>✕</IconButton>
                                    </>
                                ),
                            }))}
                        />
                        {eclipseChosen && !eclipses.some(e => EclipseUtil.toKey(e) === eclipseKey) ? (
                            <PaneRow>
                                <Button sx={{ flex: 1 }} onClick={() => showEclipse(eclipseChosen, true)}>show {formatInstant(eclipseChosen.peak).substring(0, 10)}</Button>
                                <Button disabled={renderActive} title="set the instant to the greatest eclipse" onClick={() => onApply({ instant: eclipseChosen.peak })}>go</Button>
                            </PaneRow>
                        ) : null}
                    </>
                ) : null}
                {warnings}
            </Box>
        );
    }

    if (page?.kind === 'label') {
        return (
            <Box>
                <PageHead crumb="style › items" name="labels" onBack={back} eye={kinds.label.all > 0 ? { shown: kinds.label.shown > 0, onToggle: kinds.label.toggle } : undefined} />
                <PaneSection title="look" />
                <LabelLookRows title="labels" look={symbology.label} onChange={label => onChange({ symbology: { ...symbology, label } })} />
                <EachRows
                    empty="none yet, place one in content"
                    entries={labels.map(l => ({
                        key: l.id,
                        label: l.text || GroundLabelUtil.formatCoordinates(l.lon, l.lat),
                        shown: l.visible,
                        onToggle: () => onChange({ labels: labels.map(o => o.id === l.id ? { ...o, visible: !l.visible } : o) }),
                    }))}
                />
                {warnings}
            </Box>
        );
    }

    if (windLevel) {
        const key = String(windLevel.level);
        const look = WindUtil.toLevelLook(symbology.wind, windLevel);
        return (
            <Box>
                <PageHead crumb="style › wind" name={WindUtil.toLevelLabel(windLevel.level)} onBack={back} eye={{ shown: look.shown, onToggle: () => changeWindLevel(key, { shown: !look.shown }) }} />
                {!layers.wind ? <PaneNote>The wind is off in display, switch it on there to see this level.</PaneNote> : null}
                <WindLevelRows look={look} set={symbology.wind[key] ?? {}} onChange={change => changeWindLevel(key, change)} autoColor={windAutoColor} />
            </Box>
        );
    }

    if (cloudLayer) {
        const look = symbology.cloud[cloudLayer.key];
        return (
            <Box>
                <PageHead crumb="style › clouds" name={`${cloudLayer.key} · ${(cloudLayer.altitude / 1000).toFixed(1)} km`} onBack={back} eye={{ shown: look.shown, onToggle: () => changeCloud(cloudLayer.key, { ...look, shown: !look.shown }) }} />
                <CloudLayerRows name={cloudLayer.key} look={look} onChange={change => changeCloud(cloudLayer.key, change)} />
            </Box>
        );
    }

    if (geoLayer) {
        return (
            <Box>
                <PageHead crumb="style › geodata" name={geoLayer.fileName} onBack={back} eye={{ shown: geoLayer.visible, onToggle: () => toggleLayer(geoLayer.id) }} />
                {/* the editor of a layer's look, in the compact look of the earlier panels until it is rebuilt */}
                <Box sx={{ fontFamily: FONT_FAMILY, fontSize: '11px', lineHeight: '17px', color: '#e6e6e6', pt: 1 }}>
                    <GeoJsonLayerStyleComponent
                        key={geoLayer.id}
                        layer={geoLayer}
                        onChange={change => onChange({ geoJsonLayers: geoJsonLayers.map(l => l.id === geoLayer.id ? { ...l, ...change } : l) })}
                    />
                </Box>
            </Box>
        );
    }

    const windShown = windLevels.filter(index => WindUtil.toLevelLook(symbology.wind, index).shown).length;
    const cloudsShown = CloudUtil.LAYERS.filter(({ key }) => symbology.cloud[key].shown).length;

    return (
        <Box>
            {listHead}
            <PaneSection title="items" />
            <PaneItemRow label="flights" note={count(kinds.flight.shown, kinds.flight.all)} shown={kinds.flight.all === 0 || kinds.flight.shown > 0} onToggle={kinds.flight.all > 0 ? kinds.flight.toggle : undefined} onOpen={() => setPage({ kind: 'route', route: 'flight' })} />
            <PaneItemRow label="labels" note={count(kinds.label.shown, kinds.label.all)} shown={kinds.label.all === 0 || kinds.label.shown > 0} onToggle={kinds.label.all > 0 ? kinds.label.toggle : undefined} onOpen={() => setPage({ kind: 'label' })} />
            <PaneItemRow label="great circles" note={count(kinds.circle.shown, kinds.circle.all)} shown={kinds.circle.all === 0 || kinds.circle.shown > 0} onToggle={kinds.circle.all > 0 ? kinds.circle.toggle : undefined} onOpen={() => setPage({ kind: 'route', route: 'circle' })} />
            <PaneItemRow label="eclipses" note={`${eclipses.filter(e => e.visible).length} shown`} onOpen={() => setPage({ kind: 'route', route: 'eclipse' })} />

            {windLevels.length > 0 ? (
                <>
                    <PaneGroupHead open={groups.wind} title="wind" note={layers.wind ? count(windShown, windLevels.length) : 'off in display'} onToggle={() => toggleGroup('wind')} />
                    {groups.wind ? windLevels.map(index => {
                        const shown = WindUtil.toLevelLook(symbology.wind, index).shown;
                        return <PaneItemRow key={index.level} indent label={WindUtil.toLevelLabel(index.level)} shown={shown} onToggle={() => changeWindLevel(String(index.level), { shown: !shown })} onOpen={() => setPage({ kind: 'wind', level: String(index.level) })} />;
                    }) : null}
                </>
            ) : null}

            {cloudIndex ? (
                <>
                    <PaneGroupHead open={groups.clouds} title="clouds" note={count(cloudsShown, CloudUtil.LAYERS.length)} onToggle={() => toggleGroup('clouds')} />
                    {groups.clouds ? CloudUtil.LAYERS.map(({ key, altitude }) => (
                        <PaneItemRow key={key} indent label={`${key} · ${(altitude / 1000).toFixed(1)} km`} shown={symbology.cloud[key].shown} onToggle={() => changeCloud(key, { ...symbology.cloud[key], shown: !symbology.cloud[key].shown })} onOpen={() => setPage({ kind: 'cloud', layer: key })} />
                    )) : null}
                </>
            ) : null}

            {geoJsonLayers.length > 0 ? (
                <>
                    <PaneGroupHead open={groups.geo} title="geodata" note={count(geoJsonLayers.filter(l => l.visible).length, geoJsonLayers.length)} onToggle={() => toggleGroup('geo')} />
                    {groups.geo ? geoJsonLayers.map(l => (
                        <PaneItemRow key={l.id} indent label={l.fileName} shown={l.visible} onToggle={() => toggleLayer(l.id)} onOpen={() => setPage({ kind: 'geo', id: l.id })} />
                    )) : null}
                </>
            ) : null}

            {warnings}
        </Box>
    );

}

export default StyleItemsComponent;
