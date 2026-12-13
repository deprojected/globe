import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ISymbolOverride, TSymbol, TSymbolType } from "./types/IGeoJsonLayer";
import { SymbolUtil, TSymbolProp, TSymbolValue } from "../utils/SymbolUtil";
import { NumberField } from "./NumberFieldComponent";
import { ACCENT, CHECKBOX_STYLE, COLOR_INPUT_STYLE, CONTROL_HEIGHT, ICON_BUTTON_STYLE, ICON_WIDTH, BUTTON_STYLE, PANEL_STYLE, ROW_STYLE, SECTION_STYLE, toRowTitleStyle } from "./panelStyles";

const toCssColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
const fromCssColor = (color: string): number => parseInt(color.substring(1), 16);

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/**
 * a symbol drawn small: a marker, a line or a square with its outline (and a band inside its border), the opacities as they are, the sizes scaled down to fit
 */
export function SymbolPreview(props: { symbol: TSymbol }) {

    const { symbol } = props;
    const w = 20;
    const h = 18;
    // a band fades from the point or line outwards
    const gradientId = useId().replace(/:/g, '');
    const banded = symbol.bandOpacity > 0 && symbol.bandWidth > 0;
    const stops = [0, 0.25, 0.5, 0.75, 1].map(t => <stop key={t} offset={t} stopColor={toCssColor(symbol.color)} stopOpacity={symbol.bandOpacity * (1 - t) ** 2} />);

    let content: React.ReactElement;
    switch (symbol.type) {
        case 'point': {
            const r = clamp(symbol.size / 2, 2, 7);
            // the rim like the marker's texture (see GeoJsonLayerComponent)
            content = (
                <>
                    {banded ? <circle cx={w / 2} cy={h / 2} r={h / 2} fill={`url(#${gradientId})`} /> : null}
                    <circle cx={w / 2} cy={h / 2} r={r} fill={toCssColor(symbol.color)} fillOpacity={symbol.opacity} stroke="#333333" strokeOpacity={symbol.opacity} strokeWidth={Math.max(0.75, r * 0.2)} />
                </>
            );
            break;
        }
        case 'line':
            content = (
                <>
                    {banded ? <rect x={0} y={1} width={w} height={h - 2} fill={`url(#${gradientId})`} /> : null}
                    <line x1={2} y1={h / 2} x2={w - 2} y2={h / 2} stroke={toCssColor(symbol.color)} strokeOpacity={symbol.opacity} strokeWidth={clamp(symbol.width, 0.75, 6)} strokeDasharray={symbol.dashed ? '4 2.5' : undefined} />
                </>
            );
            break;
        case 'fill': {
            const outlineWidth = clamp(symbol.outline.width, 0.75, 3);
            const banded = symbol.bandOpacity > 0 && symbol.bandWidth > 0;
            content = (
                <>
                    <rect x={3} y={3} width={w - 6} height={h - 6} fill={toCssColor(symbol.color)} fillOpacity={symbol.opacity} />
                    {banded ? <rect x={4.5} y={4.5} width={w - 9} height={h - 9} fill="none" stroke={toCssColor(symbol.color)} strokeOpacity={symbol.bandOpacity} strokeWidth={3} /> : null}
                    <rect x={3} y={3} width={w - 6} height={h - 6} fill="none" stroke={toCssColor(symbol.outline.color)} strokeOpacity={symbol.outline.opacity} strokeWidth={outlineWidth} strokeDasharray={symbol.outline.dashed ? '3 2' : undefined} />
                </>
            );
            break;
        }
    }

    return (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: 'block' }}>
            {banded && symbol.type === 'point' ? <defs><radialGradient id={gradientId}>{stops}</radialGradient></defs> : null}
            {/* from the middle up and down: two pads of one gradient */}
            {banded && symbol.type === 'line' ? <defs><linearGradient id={gradientId} x1="0" y1="0.5" x2="0" y2="0" spreadMethod="reflect">{stops}</linearGradient></defs> : null}
            {content}
        </svg>
    );

}

export interface ISymbolSwatchProps {
    symbol: TSymbol;
    title: string;
    /**
     * true while its dialog is open
     */
    active?: boolean;
    onClick: (anchor: DOMRect) => void;
}

/**
 * a symbol as a button, where a color swatch would be, a click opens the symbol's dialog
 */
export function SymbolSwatch(props: ISymbolSwatchProps) {

    const { symbol, title, active, onClick } = props;

    return (
        <button
            data-symbol-swatch=""
            style={{
                ...COLOR_INPUT_STYLE,
                width: ICON_WIDTH,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderColor: active ? ACCENT : 'rgba(255, 255, 255, 0.3)',
                backgroundColor: 'rgba(0, 0, 0, 0.25)',
            }}
            title={title}
            onClick={e => onClick(e.currentTarget.getBoundingClientRect())}
        >
            <SymbolPreview symbol={symbol} />
        </button>
    );

}

interface IPropRow {
    prop: TSymbolProp;
    label: string;
    kind: 'color' | 'percent' | 'number' | 'boolean';
    min?: number;
    max?: number;
    step?: number;
    unit?: string;
    title: string;
}

/**
 * the rows of the dialog per symbol type, in sections
 */
const SECTIONS: Record<TSymbolType, { title?: string, rows: IPropRow[] }[]> = {
    point: [
        {
            title: 'marker',
            rows: [
                { prop: 'color', label: 'color', kind: 'color', title: 'color of the marker (and of the band)' },
                { prop: 'opacity', label: 'opacity', kind: 'percent', title: 'opacity of the marker' },
                { prop: 'size', label: 'size', kind: 'number', min: 1, max: 50, step: 1, unit: 'px', title: 'diameter of the marker' },
            ],
        },
        {
            title: 'band',
            rows: [
                { prop: 'bandOpacity', label: 'opacity', kind: 'percent', title: 'opacity of the band around the point, at the point' },
                { prop: 'bandWidth', label: 'radius', kind: 'number', min: 0, max: 1000, step: 25, unit: 'km', title: 'radius of the band around the point on the ground, fading outwards, 0 for none' },
            ],
        },
    ],
    line: [
        {
            title: 'line',
            rows: [
                { prop: 'color', label: 'color', kind: 'color', title: 'color of the line (and of the band)' },
                { prop: 'opacity', label: 'opacity', kind: 'percent', title: 'opacity of the line' },
                { prop: 'width', label: 'width', kind: 'number', min: 0.5, max: 20, step: 0.5, unit: 'px', title: 'width of the line' },
                { prop: 'dashed', label: 'dashed', kind: 'boolean', title: 'draw the line dashed, the dashes have a fixed length on the ground' },
            ],
        },
        {
            title: 'band',
            rows: [
                { prop: 'bandOpacity', label: 'opacity', kind: 'percent', title: 'opacity of the band along the line, at the line' },
                { prop: 'bandWidth', label: 'width', kind: 'number', min: 0, max: 1000, step: 25, unit: 'km', title: 'width of the band on each side of the line on the ground, fading outwards, 0 for none' },
            ],
        },
    ],
    fill: [
        {
            title: 'fill',
            rows: [
                { prop: 'color', label: 'color', kind: 'color', title: 'color of the fill (and of the band)' },
                { prop: 'opacity', label: 'opacity', kind: 'percent', title: 'opacity of the fill' },
            ],
        },
        {
            title: 'band',
            rows: [
                { prop: 'bandOpacity', label: 'opacity', kind: 'percent', title: 'opacity of the band along the inside of the border, at the border' },
                { prop: 'bandWidth', label: 'width', kind: 'number', min: 0, max: 1000, step: 25, unit: 'km', title: 'width of the band along the inside of the border, fading into the fill, 0 for none' },
            ],
        },
        {
            title: 'outline',
            rows: [
                { prop: 'outline.color', label: 'color', kind: 'color', title: 'color of the outline' },
                { prop: 'outline.opacity', label: 'opacity', kind: 'percent', title: 'opacity of the outline' },
                { prop: 'outline.width', label: 'width', kind: 'number', min: 0.5, max: 20, step: 0.5, unit: 'px', title: 'width of the outline' },
                { prop: 'outline.dashed', label: 'dashed', kind: 'boolean', title: 'draw the outline dashed, the dashes have a fixed length on the ground' },
            ],
        },
    ],
};

const DIALOG_WIDTH = 236;
const rowTitleStyle = toRowTitleStyle('52px');

export interface ISymbolDialogProps {
    /**
     * the swatch the dialog belongs to, it opens next to it
     */
    anchor: DOMRect;
    title: string;
    /**
     * the symbol as it is drawn (without the layer's opacity)
     */
    symbol: TSymbol;
    /**
     * set for the symbol of a single value: it can override every property of the base symbol, overridden properties can be reset
     */
    value?: {
        override?: ISymbolOverride;
        onReset: (prop?: TSymbolProp) => void;
    };
    /**
     * for the base symbol with a field: the colors come from the scheme (the base symbol's color is not used)
     */
    colorsFromScheme?: boolean;
    onChange: (prop: TSymbolProp, value: TSymbolValue) => void;
    /**
     * for the base symbol of a fill: the outline takes the fill's color
     */
    onOutlineFromFillChange?: (outlineFromFill: boolean) => void;
    onClose: () => void;
}

/**
 * the properties of a point, line or fill symbol, edited live, next to the swatch that opened it
 * closed by a click outside or by escape
 */
export function SymbolDialog(props: ISymbolDialogProps) {

    const { anchor, title, symbol, value, colorsFromScheme, onChange, onOutlineFromFillChange, onClose } = props;

    const dialogRef = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState<{ left: number, top: number }>({ left: anchor.right + 8, top: anchor.top });

    // next to the swatch, on its left if there is no room on its right, within the window
    useLayoutEffect(() => {
        const height = dialogRef.current?.offsetHeight ?? 0;
        const left = anchor.right + 8 + DIALOG_WIDTH <= window.innerWidth ? anchor.right + 8 : Math.max(8, anchor.left - 8 - DIALOG_WIDTH);
        const top = clamp(anchor.top - 8, 8, Math.max(8, window.innerHeight - height - 8));
        setPosition({ left, top });
    }, [anchor, symbol.type]);

    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    useEffect(() => {
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target as Element | null;
            // a click on a swatch opens its own dialog (or closes this one), see SymbolSwatch
            if (dialogRef.current?.contains(target) || target?.closest?.('[data-symbol-swatch]')) {
                return;
            }
            onCloseRef.current();
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                onCloseRef.current();
            }
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('keydown', onKeyDown, true);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('keydown', onKeyDown, true);
        };
    }, []);

    const isOverridden = (prop: TSymbolProp) => SymbolUtil.getOverride(value?.override, prop) !== undefined;
    const hasOverrides = !!value?.override && Object.keys(value.override).length > 0;

    const renderControl = (row: IPropRow) => {
        const current = SymbolUtil.get(symbol, row.prop);
        switch (row.kind) {
            case 'color': {
                if (row.prop === 'color' && colorsFromScheme) {
                    return <span style={{ opacity: 0.6 }}>from the scheme, per value</span>;
                }
                const fromFill = row.prop === 'outline.color' && symbol.type === 'fill' && symbol.outlineFromFill && !isOverridden(row.prop);
                return (
                    <>
                        {!(fromFill && colorsFromScheme) ? (
                            <input
                                type="color"
                                style={{ ...COLOR_INPUT_STYLE, opacity: fromFill ? 0.5 : 1 }}
                                value={toCssColor(current as number)}
                                title={row.title}
                                onChange={e => onChange(row.prop, fromCssColor(e.target.value))}
                            />
                        ) : null}
                        {row.prop === 'outline.color' && symbol.type === 'fill' && onOutlineFromFillChange ? (
                            <label style={{ ...ROW_STYLE, gap: '4px', cursor: 'pointer' }} title={colorsFromScheme ? "the outline takes the color of each value's fill, lightened" : "the outline takes the fill's color, lightened"}>
                                <input type="checkbox" style={CHECKBOX_STYLE} checked={symbol.outlineFromFill} onChange={e => onOutlineFromFillChange(e.target.checked)} />
                                <span style={{ opacity: 0.6 }}>from fill</span>
                            </label>
                        ) : null}
                        {fromFill && !onOutlineFromFillChange ? <span style={{ opacity: 0.6 }}>from fill</span> : null}
                    </>
                );
            }
            case 'percent':
                return (
                    <>
                        <NumberField min={0} max={100} step={5} value={Math.round((current as number) * 100)} title={row.title} onChange={v => onChange(row.prop, v / 100)} />
                        <span style={{ opacity: 0.6 }}>%</span>
                    </>
                );
            case 'number':
                return (
                    <>
                        <NumberField min={row.min} max={row.max} step={row.step ?? 1} value={current as number} title={row.title} onChange={v => onChange(row.prop, v)} />
                        <span style={{ opacity: 0.6 }}>{row.unit}</span>
                    </>
                );
            case 'boolean':
                return <input type="checkbox" style={CHECKBOX_STYLE} checked={current as boolean} title={row.title} onChange={e => onChange(row.prop, e.target.checked)} />;
        }
    };

    return (
        <div
            ref={dialogRef}
            style={{
                ...PANEL_STYLE,
                position: 'fixed',
                left: position.left,
                top: position.top,
                width: `${DIALOG_WIDTH}px`,
                maxHeight: 'calc(100% - 16px)',
                zIndex: 1000,
                backgroundColor: 'rgba(30, 30, 28, 0.97)',
                boxShadow: '0 4px 16px rgba(0, 0, 0, 0.5)',
            }}
            onPointerDown={e => e.stopPropagation()}
        >
            <div style={{ ...ROW_STYLE, justifyContent: 'space-between' }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={title}>{title}</span>
                <button style={{ ...ICON_BUTTON_STYLE, height: CONTROL_HEIGHT }} title="close [esc]" onClick={onClose}>✕</button>
            </div>
            {SECTIONS[symbol.type].map((section, index) => (
                <div key={section.title ?? index} style={SECTION_STYLE}>
                    {section.title ? <div style={{ opacity: 0.6 }}>{section.title}</div> : null}
                    {section.rows.map(row => (
                        <div key={row.prop} style={ROW_STYLE}>
                            <span style={{ ...rowTitleStyle, color: isOverridden(row.prop) ? ACCENT : undefined, opacity: isOverridden(row.prop) ? 1 : 0.6 }} title={isOverridden(row.prop) ? 'set for this value' : value ? 'from the base symbol' : undefined}>{row.label}</span>
                            {renderControl(row)}
                            {value && isOverridden(row.prop) ? (
                                <button style={{ ...ICON_BUTTON_STYLE, marginLeft: 'auto' }} title={row.prop === 'color' ? "the scheme's color again" : 'from the base symbol again'} onClick={() => value.onReset(row.prop)}>↺</button>
                            ) : null}
                        </div>
                    ))}
                </div>
            ))}
            {value ? (
                <div style={{ ...ROW_STYLE, ...SECTION_STYLE }}>
                    <span style={{ opacity: 0.6 }}>{hasOverrides ? 'highlighted: set for this value' : 'all from the base symbol'}</span>
                    <button style={{ ...BUTTON_STYLE, marginLeft: 'auto' }} disabled={!hasOverrides} title="take everything from the base symbol and the scheme again" onClick={() => value.onReset()}>reset</button>
                </div>
            ) : null}
        </div>
    );

}
