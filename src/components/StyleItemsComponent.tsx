import { Box, IconButton, Switch } from "@mui/material";
import { ReactNode, useEffect, useRef, useState } from "react";
import { CloudUtil, useCloudIndex } from "../utils/CloudUtil";
import { FONT_FAMILY, isTextFont, TEXT_FONTS } from "../utils/FontUtil";
import { FlightUtil } from "../utils/FlightUtil";
import { CompassRoseUtil } from "../utils/CompassRoseUtil";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { GroupEyeUtil } from "../utils/GroupEyeUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { HourDialUtil } from "../utils/HourDialUtil";
import { CreatureUtil } from "../utils/CreatureUtil";
import { MountainUtil } from "../utils/MountainUtil";
import { ScaleBarUtil } from "../utils/ScaleBarUtil";
import { IStyleState } from "../utils/StyleUtil";
import { SymbolUtil } from "../utils/SymbolUtil";
import { TintKeyUtil } from "../utils/TintKeyUtil";
import { PANEL_DIVIDER, PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { BufferUtil } from "../utils/BufferUtil";
import { SunPathUtil } from "../utils/SunPathUtil";
import { TriangleUtil } from "../utils/TriangleUtil";
import { useWindIndex, useWindLevels, WindUtil } from "../utils/WindUtil";
import GeoJsonLayerStyleComponent from "./GeoJsonLayerStyleComponent";
import LabelSymbolSwatches from "./LabelSymbolComponent";
import { BackIcon, ResetIcon } from "./PanelIcons";
import { PaneColor, PaneEye, PaneGroupHead, PaneItemRow, PaneLabel, PaneNote, PaneNumberField, PanePercentRow, PaneRow, PaneSection, PaneSelect, PaneSlider } from "./PaneUi";
import RouteSymbolSwatch from "./RouteSymbolComponent";
import { SymbolDialog, SymbolSwatch } from "./SymbolComponent";
import { IAreaLabelSymbol } from "./types/IGeoJsonLayer";
import { DEFAULT_LAYER_SETTINGS, toTintStrength, toWaterlineOpacity } from "./types/ILayerSettings";
import { IBufferLook, ICloudLayerLook, IGroundPrintLook, ILabelLook, IRouteLook, ISunPathLook, ITriangleLook, IWindLevelLook, TCloudLayer } from "./types/ISymbology";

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
     * open the page of a geojson layer (from the content tab), a new count opens it again
     */
    layerRequest?: { id: string, count: number };
    /**
     * shown above the list, not above a page (the display settings)
     */
    listHead?: ReactNode;
}

type TRouteKind = 'flight' | 'circle' | 'triangle' | 'sunPath' | 'eclipse';

/**
 * the names of the kinds, in the list and in the dialogs' titles, and of their owners, for the leader's "from ..." color
 */
const ROUTE_KINDS: { kind: TRouteKind, name: string, owner: string, line: string }[] = [
    { kind: 'flight', name: 'flights', owner: 'flight', line: 'route and marker' },
    { kind: 'circle', name: 'great circles', owner: 'circle', line: 'between the ends, the rest thinner' },
    { kind: 'triangle', name: 'triangles', owner: 'triangle', line: 'the sides' },
    { kind: 'sunPath', name: 'sun paths', owner: 'sun path', line: 'arc, rise, set and towards the sun' },
    { kind: 'eclipse', name: 'eclipses', owner: 'eclipse', line: 'center line, limits and shadows' },
];

/**
 * what is printed on the ground, for the sizes each of them comes in
 */
const GROUND_PRINTS = { scaleBar: ScaleBarUtil, tintKey: TintKeyUtil, compassRose: CompassRoseUtil, hourDial: HourDialUtil, mountains: MountainUtil, creatures: CreatureUtil };

/**
 * the rows all of them have: size, opacity, font (those with texts) and color, the children go before the font
 */
const GroundPrintRows = (props: { kind: keyof typeof GROUND_PRINTS, name: string, colorTitle: string, look: IGroundPrintLook, onChange: (change: Partial<IGroundPrintLook>) => void, children?: ReactNode }) => {
    const { kind, name, colorTitle, look, onChange, children } = props;
    const sizeName = kind === 'compassRose' || kind === 'hourDial' ? 'diameter' : kind === 'mountains' || kind === 'creatures' ? 'size' : 'length';
    return (
        <>
            <PaneRow>
                <PaneLabel title={`the ${sizeName} of the ${name} on the ground`}>{sizeName}</PaneLabel>
                <PaneSelect aria-label={`${sizeName} of the ${name}`} value={look.km} onChange={e => onChange({ km: Number(e.target.value) })}>
                    {GROUND_PRINTS[kind].LENGTHS_KM.map(km => <option key={km} value={km}>{km} km</option>)}
                </PaneSelect>
            </PaneRow>
            <PanePercentRow label="opacity" title={`opacity of the ${name}`} value={look.opacity} onChange={opacity => onChange({ opacity })} />
            {children}
            {kind !== 'mountains' && kind !== 'creatures' ? (
                <PaneRow>
                    <PaneLabel title={`the font of the ${name}`}>font</PaneLabel>
                    <PaneSelect aria-label={`font of the ${name}`} value={look.font ?? 'serif'} onChange={e => isTextFont(e.target.value) && onChange({ font: e.target.value === 'serif' ? undefined : e.target.value })}>
                        {TEXT_FONTS.map(font => <option key={font.value} value={font.value}>{font.label}</option>)}
                    </PaneSelect>
                </PaneRow>
            ) : null}
            <PaneRow>
                <PaneLabel>color</PaneLabel>
                <PaneColor label={`${name} color`} title={colorTitle} value={look.color} onChange={color => onChange({ color })} />
            </PaneRow>
        </>
    );
};

/**
 * the page open in place of the list, undefined for the list
 */
type TPage =
    | { kind: 'route', route: TRouteKind }
    | { kind: 'label' }
    | { kind: 'buffer' }
    | { kind: 'scaleBar' | 'compassRose' | 'hourDial' | 'mountains' | 'creatures' }
    | { kind: 'tints' | 'waterlines' }
    | { kind: 'wind', level: string }
    | { kind: 'cloud', layer: TCloudLayer }
    | { kind: 'geo', id: string };

/**
 * the sections of the list, and the wind and the clouds, which unfold within the weather
 */
type TGroup = 'content' | 'cartography' | 'weather' | 'geo' | 'wind' | 'clouds';

const count = (shown: number, all: number) => `${shown} / ${all}`;

/**
 * the head of a page: back to the list, where the item belongs, its name, and an eye where it is shown or not
 */
function PageHead(props: { crumb: string, name: string, onBack: () => void, eye?: { shown: boolean, disabled?: boolean, onToggle: () => void } }) {
    const { crumb, name, onBack, eye } = props;
    // a page opened from far down the list starts at its top
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        // in braces: browsers may return a promise from scrollIntoView, which react would take for a clean-up
        ref.current?.scrollIntoView({ block: 'nearest' });
    }, []);
    return (
        <Box ref={ref} sx={{ display: 'flex', alignItems: 'center', gap: '10px', py: '10px', borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
            <IconButton aria-label="back to the list" title="back to the list" onClick={onBack}><BackIcon fontSize="small" /></IconButton>
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ fontSize: '12px', color: PANEL_TEXT_DIM }}>{crumb}</Box>
                <Box sx={{ fontSize: '17px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</Box>
            </Box>
            {eye ? <PaneEye shown={eye.shown} label={name} disabled={eye.disabled} onToggle={eye.onToggle} /> : null}
        </Box>
    );
}

/**
 * the labels of a kind: shown (unless always, as the labels on the ground), the length of their leader lines (unless they have none, as those of the sun paths), their text and leader symbols
 */
function LabelLookRows(props: { title: string, look: ILabelLook, onChange: (look: ILabelLook) => void, owner?: string, ownerColor?: number, leaderless?: boolean, shown?: { checked: boolean, onChange: (shown: boolean) => void } }) {
    const { title, look, onChange, owner, ownerColor, leaderless, shown } = props;
    return (
        <>
            {shown ? (
                <PaneRow>
                    <Box component="label" htmlFor={`label-shown-${title}`} sx={{ flex: 1, cursor: 'pointer' }}>labels shown</Box>
                    <Switch id={`label-shown-${title}`} checked={shown.checked} onChange={e => shown.onChange(e.target.checked)} />
                </PaneRow>
            ) : null}
            {leaderless ? null : <PaneRow>
                <PaneLabel title="length of the leader lines, which point away from the surface, in pixels of the exported frame (shorter when seen from above)">leader</PaneLabel>
                <PaneNumberField label="length of the leader lines in pixels" min={0} step={10} value={look.length} disabled={shown && !shown.checked} onChange={length => onChange({ ...look, length })} />
                <Box component="span" sx={{ color: PANEL_TEXT_DIM }}>px</Box>
            </PaneRow>}
            <PaneRow>
                <PaneLabel title="the symbols of the text and the leader line">symbols</PaneLabel>
                <LabelSymbolSwatches title={title} symbols={look.symbols} owner={owner} ownerColor={ownerColor} onChange={symbols => onChange({ ...look, symbols })} />
            </PaneRow>
        </>
    );
}

/**
 * the line of all flights, great circles, triangles, sun paths or eclipses, and their labels
 */
function RouteLookRows(props: { name: string, owner: string, line: string, look: IRouteLook, onChange: (look: IRouteLook) => void, lineRows?: ReactNode, leaderless?: boolean }) {
    const { name, owner, line, look, onChange, lineRows, leaderless } = props;
    return (
        <>
            <PaneSection title="line" />
            <PaneRow>
                <Box component="span" sx={{ flex: 1, color: PANEL_TEXT_DIM, fontSize: '13px' }}>{line}</Box>
                <RouteSymbolSwatch title={name} symbol={look.route} onChange={route => onChange({ ...look, route })} />
            </PaneRow>
            {lineRows}
            <PaneSection title="label" />
            <LabelLookRows
                title={name}
                look={look.label}
                onChange={label => onChange({ ...look, label })}
                owner={owner}
                ownerColor={look.route.color}
                leaderless={leaderless}
                shown={{ checked: look.labelShown, onChange: labelShown => onChange({ ...look, labelShown }) }}
            />
        </>
    );
}

/**
 * the fill of triangles, buffers or sun paths: its opacity and its color, that of the line until set
 */
function FillRows(props: { opacity: number, color?: number, lineColor: number, line: string, onChange: (change: { fillOpacity?: number, fillColor?: number }) => void }) {
    const { opacity, color, lineColor, line, onChange } = props;
    return (
        <>
            <PaneSection title="fill" />
            <PanePercentRow label="opacity" title="opacity of the fill, 0 % for none" value={opacity} onChange={fillOpacity => onChange({ fillOpacity })} />
            <PaneRow>
                <PaneLabel>color</PaneLabel>
                <PaneColor label="fill color" title="color of the fill" value={color ?? lineColor} disabled={opacity === 0} onChange={fillColor => onChange({ fillColor })} />
                {color !== undefined ? (
                    <IconButton aria-label={`back to the color of the ${line}`} title={`back to the color of the ${line}`} onClick={() => onChange({ fillColor: undefined })}><ResetIcon fontSize="small" /></IconButton>
                ) : <Box component="span" sx={{ color: PANEL_TEXT_DIM }}>as the {line}</Box>}
            </PaneRow>
        </>
    );
}

/**
 * the radii along the rings of the buffers: shown, and their text
 */
function RadiusTextRow(props: { symbol: IAreaLabelSymbol, onChange: (symbol: IAreaLabelSymbol) => void }) {
    const { symbol, onChange } = props;
    const [anchor, setAnchor] = useState<DOMRect>();
    return (
        <PaneRow>
            <Box component="label" htmlFor="buffer-radius-text" sx={{ flex: 1, cursor: 'pointer' }} title="the radius of each ring on the ground, in a gap of its line, in smaller letters where the ring is small or bends">radii on the rings</Box>
            <Switch id="buffer-radius-text" checked={symbol.shown} onChange={e => onChange({ ...symbol, shown: e.target.checked })} />
            <SymbolSwatch symbol={symbol} active={!!anchor} title="the radii on the rings" onClick={rect => setAnchor(current => current ? undefined : rect)} />
            {anchor ? <SymbolDialog anchor={anchor} title="buffers: radii" symbol={symbol} hidden={['offset']} onChange={(prop, value) => onChange(SymbolUtil.set(symbol, prop, value))} onClose={() => setAnchor(undefined)} /> : null}
        </PaneRow>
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
 * what is shown on the globe and how it looks, part of the style: a list in sections that fold, each row with an eye
 * content (what is added in the content tab: flights, labels, great circles, triangles, buffers, sun paths, eclipses), cartography (scale bar, tints, waterlines, compass rose, hour dial), weather (wind and clouds, which unfold to their levels, and the storms) and geodata (the geojson layers, the drawn groups among them), the last two with an eye for all of it
 * an item opens its own page in place of the list, all items of a kind look the same, the content tab only loads, places and removes them
 *
 * @author deprojected
 * @since 17.12.2026
 */
function StyleItemsComponent(props: IStyleItemsProps) {

    const { state, onChange, windAutoColor, listHead, layerRequest } = props;
    const { layers, symbology, geoJsonLayers, flights, labels, circles, triangles, buffers, sunPaths, eclipses } = state;

    // at an amount of 0 they count as hidden, shown again they have the default one
    const tinted = toTintStrength(layers) > 0;
    const toggleTints = () => onChange({ layers: { ...layers, tintsShown: !tinted, tints: layers.tints || DEFAULT_LAYER_SETTINGS.tints } });
    const waterlined = toWaterlineOpacity(layers) > 0;
    const toggleWaterlines = () => onChange({ layers: { ...layers, waterlinesShown: !waterlined, waterlines: layers.waterlines || DEFAULT_LAYER_SETTINGS.waterlines } });

    const [page, setPage] = useState<TPage | undefined>(undefined);
    const [groups, setGroups] = useState<Record<TGroup, boolean>>({ content: true, cartography: true, weather: false, geo: false, wind: false, clouds: false });
    const toggleGroup = (group: TGroup) => setGroups(prev => ({ ...prev, [group]: !prev[group] }));

    const windLevels = useWindLevels();
    // the storms come with the wind, where it was fetched with the reflectivity (see WindUtil)
    const hasStorms = WindUtil.hasStorms(useWindIndex());
    const cloudIndex = useCloudIndex();

    // a layer's page opened from the content tab
    useEffect(() => {
        if (layerRequest) {
            setGroups(prev => ({ ...prev, geo: true }));
            setPage({ kind: 'geo', id: layerRequest.id });
        }
    }, [layerRequest]);

    const changeWindLevel = (level: string, change: Partial<IWindLevelLook>) => {
        const merged: Record<string, unknown> = { ...symbology.wind[level], ...change };
        // a value set back to undefined is the level's default again
        Object.keys(change).forEach(key => merged[key] === undefined && delete merged[key]);
        const sanitized = WindUtil.toSanitizedWind({ [level]: merged })[level] ?? {};
        onChange({ symbology: { ...symbology, wind: { ...symbology.wind, [level]: sanitized } } });
    };
    const changeCloud = (layer: TCloudLayer, look: ICloudLayerLook) => onChange({ symbology: { ...symbology, cloud: { ...symbology.cloud, [layer]: look } } });
    const changeTriangle = (change: Partial<ITriangleLook>) => {
        const triangle: ITriangleLook = { ...symbology.triangle, ...change };
        // the color of the sides again
        if (triangle.fillColor === undefined) {
            delete triangle.fillColor;
        }
        onChange({ symbology: { ...symbology, triangle } });
    };
    const changeBuffer = (change: Partial<IBufferLook>) => {
        const buffer: IBufferLook = { ...symbology.buffer, ...change };
        // the feature and the radii stay in the color of the rings until they have their own
        if (change.route && !change.featureLine && buffer.featureLine.color === symbology.buffer.route.color) {
            buffer.featureLine = { ...buffer.featureLine, color: change.route.color };
        }
        if (change.route && !change.radiusText && buffer.radiusText.color === symbology.buffer.route.color) {
            buffer.radiusText = { ...buffer.radiusText, color: change.route.color };
        }
        // the color of the rings again
        if (buffer.fillColor === undefined) {
            delete buffer.fillColor;
        }
        onChange({ symbology: { ...symbology, buffer } });
    };
    const changeSunPath = (change: Partial<ISunPathLook>) => {
        const sunPath: ISunPathLook = { ...symbology.sunPath, ...change };
        // the color of the lines again
        if (sunPath.fillColor === undefined) {
            delete sunPath.fillColor;
        }
        onChange({ symbology: { ...symbology, sunPath } });
    };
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
        triangle: {
            shown: triangles.filter(t => t.visible).length, all: triangles.length,
            toggle: () => {
                const visible = !triangles.some(t => t.visible);
                onChange({ triangles: triangles.map(t => ({ ...t, visible })) });
            },
        },
        buffer: {
            shown: buffers.filter(b => b.visible).length, all: buffers.length,
            toggle: () => {
                const visible = !buffers.some(b => b.visible);
                onChange({ buffers: buffers.map(b => ({ ...b, visible })) });
            },
        },
        sunPath: {
            shown: sunPaths.filter(p => p.visible).length, all: sunPaths.length,
            toggle: () => {
                const visible = !sunPaths.some(p => p.visible);
                onChange({ sunPaths: sunPaths.map(p => ({ ...p, visible })) });
            },
        },
        // those stored, i.e. shown once in content
        eclipse: {
            shown: eclipses.filter(e => e.visible).length, all: eclipses.length,
            toggle: () => {
                const visible = !eclipses.some(e => e.visible);
                onChange({ eclipses: eclipses.map(e => ({ ...e, visible })) });
            },
        },
    };

    /**
     * the eye of a kind, as in its row of the list
     */
    const toEye = (kind: keyof typeof kinds) => ({ shown: kinds[kind].all === 0 || kinds[kind].shown > 0, disabled: kinds[kind].all === 0, onToggle: kinds[kind].toggle });

    // a page whose item went away (i.e. a layer removed) falls back to the list
    const windLevel = page?.kind === 'wind' ? windLevels.find(index => String(index.level) === page.level) : undefined;
    const cloudLayer = page?.kind === 'cloud' && cloudIndex ? CloudUtil.LAYERS.find(l => l.key === page.layer) : undefined;
    const geoLayer = page?.kind === 'geo' ? geoJsonLayers.find(l => l.id === page.id) : undefined;
    const routeKind = page?.kind === 'route' ? ROUTE_KINDS.find(k => k.kind === page.route) : undefined;
    const back = () => setPage(undefined);

    if (routeKind) {
        const look = symbology[routeKind.kind];
        const setLook = (change: IRouteLook) => onChange({ symbology: { ...symbology, [routeKind.kind]: { ...look, ...change } } });
        return (
            <Box>
                <PageHead crumb="style › content" name={routeKind.name} onBack={back} eye={toEye(routeKind.kind)} />
                <RouteLookRows name={routeKind.name} owner={routeKind.owner} line={routeKind.line} look={look} onChange={setLook} leaderless={routeKind.kind === 'sunPath'} lineRows={routeKind.kind === 'triangle' ? (
                    <>
                        <PaneRow>
                            <Box component="label" htmlFor="triangle-rest" sx={{ flex: 1, cursor: 'pointer' }} title="the great circles the sides lie on all around the globe, as thin lines in the same color">full great circles</Box>
                            <Switch id="triangle-rest" checked={symbology.triangle.restShown} onChange={e => changeTriangle({ restShown: e.target.checked })} />
                        </PaneRow>
                        <PaneSection title="angles" />
                        <PaneRow>
                            <Box component="label" htmlFor="triangle-angles" sx={{ flex: 1, cursor: 'pointer' }} title="the angle at each corner, with an arc, and the spherical excess in the middle">angles and excess shown</Box>
                            <Switch id="triangle-angles" checked={symbology.triangle.angleShown} onChange={e => changeTriangle({ angleShown: e.target.checked })} />
                        </PaneRow>
                        <PaneRow>
                            <PaneLabel title="font size of the angles and the excess, in pixels of the exported frame, otherwise they look like the labels">text size</PaneLabel>
                            <PaneNumberField label="text size of the angles in pixels" min={4} max={100} step={1} value={symbology.triangle.angleSize} disabled={!symbology.triangle.angleShown} onChange={angleSize => changeTriangle({ angleSize })} />
                            <Box component="span" sx={{ color: PANEL_TEXT_DIM }}>px</Box>
                        </PaneRow>
                        <FillRows opacity={symbology.triangle.fillOpacity} color={symbology.triangle.fillColor} lineColor={look.route.color} line="sides" onChange={changeTriangle} />
                    </>
                ) : routeKind.kind === 'sunPath' ? (
                    <>
                        <PaneRow>
                            <PaneLabel title="the distance of the arc from the place, and the length of the lines to it">size</PaneLabel>
                            <PaneSelect aria-label="distance of the arc from the place" value={symbology.sunPath.km} onChange={e => changeSunPath({ km: Number(e.target.value) })}>
                                {SunPathUtil.RADII_KM.map(km => <option key={km} value={km}>{km} km</option>)}
                            </PaneSelect>
                        </PaneRow>
                        <PaneSection title="numbers" />
                        <PaneRow>
                            <Box component="label" htmlFor="sun-path-angles" sx={{ flex: 1, cursor: 'pointer' }} title="the azimuth (az, from north, clockwise) of sunrise, sunset and the sun, the altitude (alt, above the horizon) of the sun and of its highest place">angles shown</Box>
                            <Switch id="sun-path-angles" checked={symbology.sunPath.angleShown} onChange={e => changeSunPath({ angleShown: e.target.checked })} />
                        </PaneRow>
                        <PaneRow>
                            <Box component="label" htmlFor="sun-path-times" sx={{ flex: 1, cursor: 'pointer' }} title="the times of these in UTC, and the length of the day below the name">times shown</Box>
                            <Switch id="sun-path-times" checked={symbology.sunPath.timeShown} onChange={e => changeSunPath({ timeShown: e.target.checked })} />
                        </PaneRow>
                        <PaneRow>
                            <PaneLabel title="font size of the angles and times, in pixels of the exported frame, otherwise they look like the labels">text size</PaneLabel>
                            <PaneNumberField label="text size of the angles and times in pixels" min={4} max={100} step={1} value={symbology.sunPath.numberSize} disabled={!symbology.sunPath.angleShown && !symbology.sunPath.timeShown} onChange={numberSize => changeSunPath({ numberSize })} />
                            <Box component="span" sx={{ color: PANEL_TEXT_DIM }}>px</Box>
                        </PaneRow>
                        <FillRows opacity={symbology.sunPath.fillOpacity} color={symbology.sunPath.fillColor} lineColor={look.route.color} line="lines" onChange={changeSunPath} />
                    </>
                ) : undefined} />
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
                {routeKind.kind === 'triangle' ? (
                    <EachRows
                        empty="none yet, place one in content"
                        entries={triangles.map(t => ({
                            key: t.id,
                            label: `${TriangleUtil.toListText(t)} · ${TriangleUtil.formatExcess(TriangleUtil.toTotals(t).excess)}`,
                            shown: t.visible,
                            onToggle: () => onChange({ triangles: triangles.map(o => o.id === t.id ? { ...o, visible: !t.visible } : o) }),
                        }))}
                    />
                ) : null}
                {routeKind.kind === 'sunPath' ? (
                    <EachRows
                        empty="none yet, place one in content"
                        entries={sunPaths.map(p => ({
                            key: p.id,
                            label: p.text || GroundLabelUtil.formatCoordinates(p.lon, p.lat),
                            shown: p.visible,
                            onToggle: () => onChange({ sunPaths: sunPaths.map(o => o.id === p.id ? { ...o, visible: !p.visible } : o) }),
                        }))}
                    />
                ) : null}
                {routeKind.kind === 'eclipse' ? <PaneNote>How all eclipses look. Which ones are shown is set in content.</PaneNote> : null}
            </Box>
        );
    }

    if (page?.kind === 'label') {
        return (
            <Box>
                <PageHead crumb="style › content" name="labels" onBack={back} eye={toEye('label')} />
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
            </Box>
        );
    }

    if (page?.kind === 'buffer') {
        const look = symbology.buffer;
        return (
            <Box>
                <PageHead crumb="style › content" name="buffers" onBack={back} eye={toEye('buffer')} />
                <RouteLookRows name="buffers" owner="buffer" line="the rings" look={look} onChange={({ route, label, labelShown }) => changeBuffer({ ...(route !== look.route ? { route } : {}), label, labelShown })} lineRows={(
                    <>
                        <PaneRow>
                            <Box component="label" htmlFor="buffer-feature" sx={{ flex: 1, cursor: 'pointer' }} title="the feature each buffer was made from: a dot for a point, a line, the outline of an area">the feature itself</Box>
                            <Switch id="buffer-feature" checked={look.featureShown} onChange={e => changeBuffer({ featureShown: e.target.checked })} />
                            <RouteSymbolSwatch title="buffers' features" symbol={look.featureLine} onChange={featureLine => changeBuffer({ featureLine })} />
                        </PaneRow>
                        <RadiusTextRow symbol={look.radiusText} onChange={radiusText => changeBuffer({ radiusText })} />
                    </>
                )} />
                <FillRows opacity={look.fillOpacity} color={look.fillColor} lineColor={look.route.color} line="rings" onChange={changeBuffer} />
                <PaneRow>
                    <Box component="label" htmlFor="buffer-fade" sx={{ flex: 1, cursor: 'pointer' }} title="the innermost step has the opacity set, each further one outwards is fainter, a country or another area the buffer was made from is a step too while it is shown, off all are alike">fainter from ring to ring</Box>
                    <Switch id="buffer-fade" checked={look.fillFade} disabled={look.fillOpacity === 0} onChange={e => changeBuffer({ fillFade: e.target.checked })} />
                </PaneRow>
                <EachRows
                    empty="none yet, place one in content"
                    entries={buffers.map(b => ({
                        key: b.id,
                        label: `${b.name} · ${BufferUtil.formatRadii(b.radiiKm)}`,
                        shown: b.visible,
                        onToggle: () => onChange({ buffers: buffers.map(o => o.id === b.id ? { ...o, visible: !b.visible } : o) }),
                    }))}
                />
            </Box>
        );
    }

    if (page?.kind === 'tints') {
        const { tintKey } = symbology;
        const changeKey = (part: Partial<IGroundPrintLook>) => onChange({ symbology: { ...symbology, tintKey: { ...tintKey, ...part } } });
        return (
            <Box>
                <PageHead crumb="style › cartography" name="tints" onBack={back} eye={{ shown: tinted, onToggle: toggleTints }} />
                <PaneSection title="look" />
                <PanePercentRow label="strength" title="the ground colored by its elevation as in a physical atlas: green lowlands, yellow and brown up to white peaks, darker blues in deeper water; 100 % for the colors alone, less lets the image of the ground through" value={layers.tints} onChange={tints => onChange({ layers: { ...layers, tints } })} />
                <PaneSection title="key" />
                <PaneRow>
                    <Box component="label" htmlFor="tint-key" sx={{ flex: 1, cursor: 'pointer' }} title="a column of boxes on the globe with the colors and the elevations where they meet">show the key</Box>
                    <Switch id="tint-key" checked={tintKey.shown} onChange={e => changeKey({ shown: e.target.checked })} />
                </PaneRow>
                {tintKey.shown ? (
                    <>
                        <GroundPrintRows kind="tintKey" name="key of the tints" colorTitle="color of the numbers and of the lines around the boxes" look={tintKey} onChange={changeKey} />
                        <PaneNote>Its place is set in content.</PaneNote>
                    </>
                ) : null}
            </Box>
        );
    }

    if (page?.kind === 'waterlines') {
        return (
            <Box>
                <PageHead crumb="style › cartography" name="waterlines" onBack={back} eye={{ shown: waterlined, onToggle: toggleWaterlines }} />
                <PaneSection title="look" />
                <PaneRow>
                    <PaneLabel title="lines along the coasts, or hatching: short strokes from the coast out to sea with a thin line along the coast itself, as on maps of the 16th and 17th century">drawn as</PaneLabel>
                    <PaneSelect aria-label="how the waterlines are drawn" value={layers.waterlinesHatched ? 'hatching' : 'lines'} onChange={e => onChange({ layers: { ...layers, waterlinesHatched: e.target.value === 'hatching' } })}>
                        <option value="lines">lines</option>
                        <option value="hatching">hatching</option>
                    </PaneSelect>
                </PaneRow>
                <PanePercentRow label="opacity" title={layers.waterlinesHatched ? 'opacity of the strokes and the coastline' : 'opacity of the line next to the coast, those farther out are fainter'} value={layers.waterlines} onChange={waterlines => onChange({ layers: { ...layers, waterlines } })} />
                <PaneRow>
                    <PaneLabel>color</PaneLabel>
                    <PaneColor label="waterlines color" title="color of the waterlines" value={layers.waterlineColor} onChange={waterlineColor => onChange({ layers: { ...layers, waterlineColor } })} />
                </PaneRow>
                <PaneNote>{layers.waterlinesHatched ? 'Short strokes along the parallels, from the coast out to sea, as on maps of the 16th and 17th century.' : 'Fine lines along the coasts, one after the other out to sea, as on engraved maps.'}</PaneNote>
            </Box>
        );
    }

    if (page?.kind === 'scaleBar' || page?.kind === 'compassRose' || page?.kind === 'hourDial' || page?.kind === 'mountains' || page?.kind === 'creatures') {
        const { kind } = page;
        const name = kind === 'scaleBar' ? 'scale bar' : kind === 'compassRose' ? 'compass rose' : kind === 'mountains' ? 'mountains' : kind === 'creatures' ? 'ships and creatures' : 'hour dial';
        const colorTitle = kind === 'scaleBar' ? 'color of the scale bar and its numbers' : kind === 'compassRose' ? 'color of the compass rose and the rhumb lines' : `color of the ${name}`;
        const look: IGroundPrintLook = symbology[kind];
        const change = (part: Partial<IGroundPrintLook>) => onChange({ symbology: { ...symbology, [kind]: { ...look, ...part } } });
        return (
            <Box>
                <PageHead crumb="style › cartography" name={name} onBack={back} eye={{ shown: look.shown, onToggle: () => change({ shown: !look.shown }) }} />
                <PaneSection title="look" />
                <GroundPrintRows kind={kind} name={name} colorTitle={colorTitle} look={look} onChange={change}>
                    {kind === 'compassRose' ? (
                        <>
                            <PaneRow>
                                <PaneLabel title="how far the rhumb lines go from the middle of the compass rose: to the first land each of them meets, or a distance, then they go on behind the land">lines go</PaneLabel>
                                <PaneSelect aria-label="reach of the rhumb lines" value={symbology.compassRose.reachKm} onChange={e => onChange({ symbology: { ...symbology, compassRose: { ...symbology.compassRose, reachKm: Number(e.target.value) } } })}>
                                    {CompassRoseUtil.REACHES_KM.map(km => <option key={km} value={km}>{km === CompassRoseUtil.TO_LAND ? 'to the next land' : `${km} km`}</option>)}
                                </PaneSelect>
                            </PaneRow>
                            <PanePercentRow label="rhumb lines" title="opacity of the rhumb lines, 0 % for none" value={symbology.compassRose.lineOpacity} onChange={lineOpacity => onChange({ symbology: { ...symbology, compassRose: { ...symbology.compassRose, lineOpacity } } })} />
                        </>
                    ) : null}
                    {kind === 'mountains' ? (
                        <PanePercentRow label="motion" title="how fast the smoke of the volcanoes moves in videos and while previewing keys, 0 % for still smoke" value={symbology.mountains.motion} onChange={motion => onChange({ symbology: { ...symbology, mountains: { ...symbology.mountains, motion } } })} />
                    ) : null}
                    {kind === 'creatures' ? (
                        <PanePercentRow label="motion" title="how fast the waves move in videos and while previewing keys, 0 % for still ones" value={symbology.creatures.motion} onChange={motion => onChange({ symbology: { ...symbology, creatures: { ...symbology.creatures, motion } } })} />
                    ) : null}
                </GroundPrintRows>
                <PaneNote>{kind === 'hourDial' ? 'It lies around the north pole, its 12 towards the sun: a meridian points to the solar time along it.' : kind === 'mountains' ? 'Drawn where the ground rises steeply, the smaller, the more of them.' : kind === 'creatures' ? 'Each is moved, resized or hidden in content. Hidden where the scale bar, the key of the tints or the compass rose lies on it.' : 'Its place is set in content.'}</PaneNote>
            </Box>
        );
    }

    if (windLevel) {
        const key = String(windLevel.level);
        const look = WindUtil.toLevelLook(symbology.wind, windLevel);
        return (
            <Box>
                <PageHead crumb="style › weather › wind" name={WindUtil.toLevelLabel(windLevel.level)} onBack={back} eye={{ shown: look.shown, onToggle: () => changeWindLevel(key, { shown: !look.shown }) }} />
                <WindLevelRows look={look} set={symbology.wind[key] ?? {}} onChange={change => changeWindLevel(key, change)} autoColor={windAutoColor} />
            </Box>
        );
    }

    if (cloudLayer) {
        const look = symbology.cloud[cloudLayer.key];
        return (
            <Box>
                <PageHead crumb="style › weather › clouds" name={`${cloudLayer.key} · ${(cloudLayer.altitude / 1000).toFixed(1)} km`} onBack={back} eye={{ shown: look.shown, onToggle: () => changeCloud(cloudLayer.key, { ...look, shown: !look.shown }) }} />
                <CloudLayerRows name={cloudLayer.key} look={look} onChange={change => changeCloud(cloudLayer.key, change)} />
            </Box>
        );
    }

    if (geoLayer) {
        return (
            <Box>
                <PageHead crumb="style › geodata" name={geoLayer.fileName} onBack={back} eye={{ shown: geoLayer.visible, onToggle: () => toggleLayer(geoLayer.id) }} />
                <GeoJsonLayerStyleComponent
                    key={geoLayer.id}
                    layer={geoLayer}
                    onChange={change => onChange({ geoJsonLayers: geoJsonLayers.map(l => l.id === geoLayer.id ? { ...l, ...change } : l) })}
                />
            </Box>
        );
    }

    // the groups: what they show, and their eyes, which hide all or show again what was shown before
    const toLevelKey = (index: (typeof windLevels)[number]) => String(index.level);
    const windShown = windLevels.filter(index => WindUtil.toLevelLook(symbology.wind, index).shown).map(toLevelKey);
    const toggleWind = () => {
        const shown = GroupEyeUtil.toToggled('wind', windLevels.map(toLevelKey), windShown, windLevels.filter(WindUtil.isMain).map(toLevelKey));
        const wind = { ...symbology.wind };
        windLevels.map(toLevelKey).forEach(level => wind[level] = { ...wind[level], shown: shown.includes(level) });
        onChange({ symbology: { ...symbology, wind } });
    };
    const cloudKeys = CloudUtil.LAYERS.map(({ key }) => key);
    const cloudsShown = cloudKeys.filter(key => symbology.cloud[key].shown);
    const toggleClouds = () => {
        const shown = GroupEyeUtil.toToggled('clouds', cloudKeys, cloudsShown, []);
        const cloud = { ...symbology.cloud };
        cloudKeys.forEach(key => cloud[key] = { ...cloud[key], shown: shown.includes(key) });
        onChange({ symbology: { ...symbology, cloud } });
    };
    const geoShown = geoJsonLayers.filter(l => l.visible).map(l => l.id);
    const toggleGeo = () => {
        const shown = GroupEyeUtil.toToggled('geo', geoJsonLayers.map(l => l.id), geoShown, []);
        onChange({ geoJsonLayers: geoJsonLayers.map(l => ({ ...l, visible: shown.includes(l.id) })) });
    };

    // all of the weather, what each part shows by default where nothing was shown before
    const weatherKeys = [...windLevels.map(index => `wind ${toLevelKey(index)}`), ...(hasStorms ? ['storms'] : []), ...(cloudIndex ? cloudKeys : [])];
    const weatherShown = weatherKeys.filter(key => key === 'storms' ? layers.storms : windShown.includes(key.replace('wind ', '')) || cloudsShown.some(cloud => cloud === key));
    const toggleWeather = () => {
        const mainWind = windLevels.filter(WindUtil.isMain).map(index => `wind ${toLevelKey(index)}`);
        const shown = GroupEyeUtil.toToggled('weather', weatherKeys, weatherShown, [...mainWind, ...weatherKeys.filter(key => !key.startsWith('wind '))]);
        const wind = { ...symbology.wind };
        windLevels.map(toLevelKey).forEach(level => wind[level] = { ...wind[level], shown: shown.includes(`wind ${level}`) });
        const cloud = { ...symbology.cloud };
        if (cloudIndex) {
            cloudKeys.forEach(key => cloud[key] = { ...cloud[key], shown: shown.includes(key) });
        }
        onChange({ symbology: { ...symbology, wind, cloud }, ...(hasStorms ? { layers: { ...layers, storms: shown.includes('storms') } } : {}) });
    };

    const contentKinds = Object.values(kinds);
    const contentCount = count(contentKinds.reduce((sum, { shown }) => sum + shown, 0), contentKinds.reduce((sum, { all }) => sum + all, 0));
    const cartography = [symbology.scaleBar.shown, tinted, waterlined, symbology.mountains.shown, symbology.creatures.shown, symbology.compassRose.shown, symbology.hourDial.shown];

    return (
        <Box>
            {listHead}
            <PaneGroupHead open={groups.content} title="content" note={contentCount} onToggle={() => toggleGroup('content')} />
            {groups.content ? (
                <>
                    <PaneItemRow label="flights" note={count(kinds.flight.shown, kinds.flight.all)} shown={kinds.flight.all === 0 || kinds.flight.shown > 0} toggleDisabled={kinds.flight.all === 0} onToggle={kinds.flight.toggle} onOpen={() => setPage({ kind: 'route', route: 'flight' })} />
                    <PaneItemRow label="labels" note={count(kinds.label.shown, kinds.label.all)} shown={kinds.label.all === 0 || kinds.label.shown > 0} toggleDisabled={kinds.label.all === 0} onToggle={kinds.label.toggle} onOpen={() => setPage({ kind: 'label' })} />
                    <PaneItemRow label="great circles" note={count(kinds.circle.shown, kinds.circle.all)} shown={kinds.circle.all === 0 || kinds.circle.shown > 0} toggleDisabled={kinds.circle.all === 0} onToggle={kinds.circle.toggle} onOpen={() => setPage({ kind: 'route', route: 'circle' })} />
                    <PaneItemRow label="triangles" note={count(kinds.triangle.shown, kinds.triangle.all)} shown={kinds.triangle.all === 0 || kinds.triangle.shown > 0} toggleDisabled={kinds.triangle.all === 0} onToggle={kinds.triangle.toggle} onOpen={() => setPage({ kind: 'route', route: 'triangle' })} />
                    <PaneItemRow label="buffers" note={count(kinds.buffer.shown, kinds.buffer.all)} shown={kinds.buffer.all === 0 || kinds.buffer.shown > 0} toggleDisabled={kinds.buffer.all === 0} onToggle={kinds.buffer.toggle} onOpen={() => setPage({ kind: 'buffer' })} />
                    <PaneItemRow label="sun paths" note={count(kinds.sunPath.shown, kinds.sunPath.all)} shown={kinds.sunPath.all === 0 || kinds.sunPath.shown > 0} toggleDisabled={kinds.sunPath.all === 0} onToggle={kinds.sunPath.toggle} onOpen={() => setPage({ kind: 'route', route: 'sunPath' })} />
                    <PaneItemRow label="eclipses" note={count(kinds.eclipse.shown, kinds.eclipse.all)} shown={kinds.eclipse.all === 0 || kinds.eclipse.shown > 0} toggleDisabled={kinds.eclipse.all === 0} onToggle={kinds.eclipse.toggle} onOpen={() => setPage({ kind: 'route', route: 'eclipse' })} />
                </>
            ) : null}

            <PaneGroupHead open={groups.cartography} title="cartography" note={count(cartography.filter(shown => shown).length, cartography.length)} onToggle={() => toggleGroup('cartography')} />
            {groups.cartography ? (
                <>
                    <PaneItemRow label="scale bar" shown={symbology.scaleBar.shown} onToggle={() => onChange({ symbology: { ...symbology, scaleBar: { ...symbology.scaleBar, shown: !symbology.scaleBar.shown } } })} onOpen={() => setPage({ kind: 'scaleBar' })} />
                    <PaneItemRow label="tints" shown={tinted} onToggle={toggleTints} onOpen={() => setPage({ kind: 'tints' })} />
                    <PaneItemRow label="waterlines" shown={waterlined} onToggle={toggleWaterlines} onOpen={() => setPage({ kind: 'waterlines' })} />
                    <PaneItemRow label="mountains" shown={symbology.mountains.shown} onToggle={() => onChange({ symbology: { ...symbology, mountains: { ...symbology.mountains, shown: !symbology.mountains.shown } } })} onOpen={() => setPage({ kind: 'mountains' })} />
                    <PaneItemRow label="ships and creatures" shown={symbology.creatures.shown} onToggle={() => onChange({ symbology: { ...symbology, creatures: { ...symbology.creatures, shown: !symbology.creatures.shown } } })} onOpen={() => setPage({ kind: 'creatures' })} />
                    <PaneItemRow label="compass rose" shown={symbology.compassRose.shown} onToggle={() => onChange({ symbology: { ...symbology, compassRose: { ...symbology.compassRose, shown: !symbology.compassRose.shown } } })} onOpen={() => setPage({ kind: 'compassRose' })} />
                    <PaneItemRow label="hour dial" shown={symbology.hourDial.shown} onToggle={() => onChange({ symbology: { ...symbology, hourDial: { ...symbology.hourDial, shown: !symbology.hourDial.shown } } })} onOpen={() => setPage({ kind: 'hourDial' })} />
                </>
            ) : null}

            {weatherKeys.length > 0 ? <PaneGroupHead open={groups.weather} title="weather" note={count(weatherShown.length, weatherKeys.length)} onToggle={() => toggleGroup('weather')} eye={{ shown: weatherShown.length > 0, onToggle: toggleWeather }} /> : null}
            {groups.weather && windLevels.length > 0 ? (
                <>
                    <PaneItemRow label="wind" note={count(windShown.length, windLevels.length)} shown={windShown.length > 0} onToggle={toggleWind} expanded={groups.wind} onOpen={() => toggleGroup('wind')} />
                    {groups.wind ? windLevels.map(index => {
                        const shown = WindUtil.toLevelLook(symbology.wind, index).shown;
                        return <PaneItemRow key={index.level} indent label={WindUtil.toLevelLabel(index.level)} shown={shown} onToggle={() => changeWindLevel(String(index.level), { shown: !shown })} onOpen={() => setPage({ kind: 'wind', level: String(index.level) })} />;
                    }) : null}
                </>
            ) : null}

            {groups.weather && hasStorms ? (
                <PaneItemRow label="storms" shown={layers.storms} onToggle={() => onChange({ layers: { ...layers, storms: !layers.storms } })} />
            ) : null}

            {groups.weather && cloudIndex ? (
                <>
                    <PaneItemRow label="clouds" note={count(cloudsShown.length, CloudUtil.LAYERS.length)} shown={cloudsShown.length > 0} onToggle={toggleClouds} expanded={groups.clouds} onOpen={() => toggleGroup('clouds')} />
                    {groups.clouds ? CloudUtil.LAYERS.map(({ key, altitude }) => (
                        <PaneItemRow key={key} indent label={`${key} · ${(altitude / 1000).toFixed(1)} km`} shown={symbology.cloud[key].shown} onToggle={() => changeCloud(key, { ...symbology.cloud[key], shown: !symbology.cloud[key].shown })} onOpen={() => setPage({ kind: 'cloud', layer: key })} />
                    )) : null}
                </>
            ) : null}

            {geoJsonLayers.length > 0 ? (
                <>
                    <PaneGroupHead open={groups.geo} title="geodata" note={count(geoShown.length, geoJsonLayers.length)} onToggle={() => toggleGroup('geo')} eye={{ shown: geoShown.length > 0, onToggle: toggleGeo }} />
                    {groups.geo ? geoJsonLayers.map(l => (
                        <PaneItemRow key={l.id} label={l.fileName} note={l.drawn ? `drawn ${GeoJsonLayerUtil.kindOf(l)}s` : undefined} shown={l.visible} onToggle={() => toggleLayer(l.id)} onOpen={() => setPage({ kind: 'geo', id: l.id })} />
                    )) : null}
                </>
            ) : null}

        </Box>
    );

}

export default StyleItemsComponent;
