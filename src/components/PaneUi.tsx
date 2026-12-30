import { Box, Button, ButtonBase, Chip, IconButton, InputBase, InputBaseProps, Slider, SliderProps, Typography } from "@mui/material";
import { ReactNode, SelectHTMLAttributes, useEffect, useRef, useState } from "react";
import { FONT_FAMILY, UI_FONT_FAMILY } from "../utils/FontUtil";
import { PANEL_DIVIDER, PANEL_TEXT, PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { ChevronDownIcon, ChevronRightIcon, EyeIcon, EyeOffIcon } from "./PanelIcons";
import { ACCENT, blurOnEnter } from "./panelStyles";

/**
 * the building blocks of the panel's tabs, sized for touch: fields of 44px, as high as the buttons, in rows of 48px
 *
 * @author deprojected
 * @since 18.12.2026
 */

export const PANE_ROW_HEIGHT = 48;
export const PANE_FIELD_HEIGHT = 44;
export const PANE_FIELD_BACKGROUND = '#2a2a27';
export const PANE_FIELD_BORDER = '#3a3a36';
export const PANE_LABEL_COLOR = '#c9c6bf';

/**
 * the root of a rebuilt tab: the font of the interface, larger than the monospace of the old panels
 */
export const Pane = (props: { children: ReactNode }) => (
    <Box sx={{ fontFamily: UI_FONT_FAMILY, fontSize: '14px', lineHeight: 1.4, color: PANEL_TEXT, pb: 1 }}>
        {props.children}
    </Box>
);

/**
 * a small uppercase heading above a group of rows
 */
export const PaneSection = (props: { title: string }) => (
    <Typography component="h2" sx={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: PANEL_TEXT_DIM, m: '18px 0 6px 0', '&:first-of-type': { mt: '10px' } }}>
        {props.title}
    </Typography>
);

export const PaneRow = (props: { children: ReactNode, gap?: string }) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: props.gap ?? '10px', minHeight: PANE_ROW_HEIGHT }}>
        {props.children}
    </Box>
);

export const PaneLabel = (props: { children: ReactNode, title?: string }) => (
    <Box component="span" title={props.title} sx={{ width: 84, flex: 'none', color: PANE_LABEL_COLOR }}>
        {props.children}
    </Box>
);

export const PaneNote = (props: { children: ReactNode }) => (
    <Typography sx={{ m: '4px 0 0 0', fontSize: '12px', lineHeight: 1.5, color: PANEL_TEXT_DIM }}>
        {props.children}
    </Typography>
);

/**
 * a text or number field, monospace for values unless mono is false
 */
export const PaneField = ({ mono = true, sx, ...props }: InputBaseProps & { mono?: boolean }) => (
    <InputBase
        {...props}
        sx={{
            height: PANE_FIELD_HEIGHT,
            boxSizing: 'border-box',
            px: '10px',
            borderRadius: '8px',
            border: `1px solid ${PANE_FIELD_BORDER}`,
            background: PANE_FIELD_BACKGROUND,
            color: PANEL_TEXT,
            fontFamily: mono ? FONT_FAMILY : UI_FONT_FAMILY,
            fontSize: '14px',
            colorScheme: 'dark',
            '&.Mui-focused': { borderColor: ACCENT },
            '&.Mui-disabled': { opacity: 0.5 },
            '& input': { p: 0 },
            '& input[type=number]': { MozAppearance: 'textfield' },
            '& input::-webkit-outer-spin-button, & input::-webkit-inner-spin-button': { WebkitAppearance: 'none', m: 0 },
            ...sx,
        }}
    />
);

/**
 * a slider with a larger thumb than the old panels' sliders, filling the room left in its row
 */
export const PaneSlider = ({ sx, ...props }: SliderProps) => (
    <Slider
        {...props}
        sx={{
            flex: 1,
            minWidth: 0,
            mx: '9px',
            height: 4,
            p: '13px 0',
            fontFamily: UI_FONT_FAMILY,
            '@media (pointer: coarse)': { p: '13px 0' },
            '& .MuiSlider-thumb': { width: 18, height: 18 },
            '& .MuiSlider-rail': { opacity: 0.3 },
            ...sx,
        }}
    />
);

export interface IPaneNumberFieldProps {
    value: number;
    min?: number;
    max?: number;
    /**
     * the value is rounded to this step when applied
     */
    step: number;
    disabled?: boolean;
    title?: string;
    label: string;
    width?: number;
    onChange: (value: number) => void;
}

/**
 * a number edited locally and applied on blur or enter (clamped and rounded to the step), changes from outside show while not editing
 */
export const PaneNumberField = (props: IPaneNumberFieldProps) => {
    const { value, min = -Infinity, max = Infinity, step, disabled, title, label, width = 76, onChange } = props;
    const [input, setInput] = useState<string>(String(value));
    const editingRef = useRef<boolean>(false);
    useEffect(() => {
        if (!editingRef.current) {
            setInput(String(value));
        }
    }, [value]);
    return (
        <PaneField
            type="number"
            sx={{ width, flex: 'none' }}
            value={input}
            disabled={disabled}
            title={title}
            inputProps={{ min, max, step, 'aria-label': label }}
            onFocus={() => editingRef.current = true}
            onChange={e => setInput(e.target.value)}
            onBlur={() => {
                editingRef.current = false;
                const parsed = parseFloat(input);
                if (Number.isFinite(parsed)) {
                    const decimals = (String(step).split('.')[1] ?? '').length;
                    const rounded = Number((Math.round(parsed / step) * step).toFixed(decimals));
                    const clamped = Math.max(min, Math.min(max, rounded));
                    onChange(clamped);
                    setInput(String(clamped));
                } else {
                    setInput(String(value));
                }
            }}
            onKeyDown={blurOnEnter}
        />
    );
};

/**
 * a row of a slider in percent for a value 0..1 and its field
 */
export const PanePercentRow = (props: { label: string, title?: string, value: number, step?: number, disabled?: boolean, before?: ReactNode, onChange: (value: number) => void }) => {
    const { label, title, value, step = 5, disabled, before, onChange } = props;
    return (
        <PaneRow>
            <PaneLabel title={title}>{label}</PaneLabel>
            {before}
            <PaneSlider min={0} max={100} step={step} value={Math.round(value * 100)} disabled={disabled} aria-label={label} onChange={(_e, v) => onChange((v as number) / 100)} />
            <PaneNumberField label={`${label} in percent`} min={0} max={100} step={1} value={Math.round(value * 100)} disabled={disabled} width={64} onChange={v => onChange(v / 100)} />
            <Box component="span" sx={{ color: PANEL_TEXT_DIM, width: 12 }}>%</Box>
        </PaneRow>
    );
};

/**
 * a row of a slider for a factor (i.e. 2.5 times) and its field, to a tenth
 */
export const PaneFactorRow = (props: { label: string, title?: string, value: number, max: number, step?: number, onChange: (value: number) => void }) => {
    const { label, title, value, max, step = 0.5, onChange } = props;
    return (
        <PaneRow>
            <PaneLabel title={title}>{label}</PaneLabel>
            <PaneSlider min={0} max={max} step={step} value={value} aria-label={label} onChange={(_e, v) => onChange(v as number)} />
            {/* the field also reports when it is left unchanged, which would replace the exact value by the rounded one shown */}
            <PaneNumberField label={`${label}, times`} min={0} max={max} step={0.1} value={value} width={64} onChange={v => v !== value && onChange(v)} />
            <Box component="span" sx={{ color: PANEL_TEXT_DIM, width: 12 }}>×</Box>
        </PaneRow>
    );
};

const toCssColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/**
 * a color swatch, the browser's color picker opens on a click
 */
export const PaneColor = (props: { value: number, label: string, title?: string, disabled?: boolean, onChange: (color: number) => void }) => (
    <Box
        component="input"
        type="color"
        aria-label={props.label}
        title={props.title ?? props.label}
        disabled={props.disabled}
        value={toCssColor(props.value)}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => props.onChange(parseInt(e.target.value.substring(1), 16))}
        sx={{
            width: PANE_FIELD_HEIGHT, height: PANE_FIELD_HEIGHT, flex: 'none', p: '3px', boxSizing: 'border-box', cursor: 'pointer',
            border: `1px solid ${PANE_FIELD_BORDER}`, borderRadius: '8px', background: PANE_FIELD_BACKGROUND,
            '&::-webkit-color-swatch-wrapper': { p: 0 }, '&::-webkit-color-swatch': { border: 'none', borderRadius: '5px' }, '&::-moz-color-swatch': { border: 'none', borderRadius: '5px' },
            '&:disabled': { opacity: 0.5, cursor: 'default' },
        }}
    />
);

/**
 * an eye that shows or hides something, amber while shown
 */
export const PaneEye = (props: { shown: boolean, label: string, disabled?: boolean, onToggle: () => void }) => (
    <IconButton
        aria-label={`${props.shown ? 'hide' : 'show'} ${props.label}`}
        aria-pressed={props.shown}
        title={`${props.shown ? 'hide' : 'show'} ${props.label}`}
        disabled={props.disabled}
        onClick={props.onToggle}
        sx={{ color: props.shown ? '#f3dc80' : '#8c8983', flex: 'none' }}
    >
        {props.shown ? <EyeIcon fontSize="small" /> : <EyeOffIcon fontSize="small" />}
    </IconButton>
);

/**
 * a chip switched on and off, amber while on
 */
export const PaneToggleChip = (props: { on: boolean, label: string, title?: string, disabled?: boolean, onToggle: () => void }) => (
    <Chip
        variant="outlined"
        label={props.label}
        title={props.title}
        aria-pressed={props.on}
        disabled={props.disabled}
        onClick={props.onToggle}
        sx={props.on ? { borderColor: ACCENT, backgroundColor: 'rgba(230, 200, 74, 0.16)', color: '#f3dc80', '&&:hover': { backgroundColor: 'rgba(230, 200, 74, 0.24)' } } : undefined}
    />
);

/**
 * the head of a group that folds, with a note (i.e. a count) and an eye for all of its members at its end
 */
export const PaneGroupHead = (props: { open: boolean, title: string, note?: string, onToggle: () => void, eye?: { shown: boolean, onToggle: () => void } }) => (
    <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 48, borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
        <ButtonBase
            aria-expanded={props.open}
            onClick={props.onToggle}
            sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '8px', minHeight: 48, justifyContent: 'flex-start', textAlign: 'left', color: PANEL_TEXT, fontFamily: UI_FONT_FAMILY, fontSize: '14px', fontWeight: 600 }}
        >
            {props.open ? <ChevronDownIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
            <Box component="span" sx={{ flex: 1 }}>{props.title}</Box>
            {props.note ? <Box component="span" sx={{ fontFamily: FONT_FAMILY, fontSize: '13px', fontWeight: 400, color: PANEL_TEXT_DIM, pr: '12px' }}>{props.note}</Box> : null}
        </ButtonBase>
        {props.eye ? <PaneEye shown={props.eye.shown} label={props.title} onToggle={props.eye.onToggle} /> : null}
    </Box>
);

/**
 * an item of a list: an optional eye (disabled where there is nothing to show or hide yet), the name, a note and a button opening its page
 * or, where it is said whether it is expanded, a group: the button unfolds its members below it
 */
export const PaneItemRow = (props: { label: string, note?: string, indent?: boolean, shown?: boolean, toggleDisabled?: boolean, onToggle?: () => void, onOpen?: () => void, expanded?: boolean, children?: ReactNode }) => {
    const { label, note, indent, shown, toggleDisabled, onToggle, onOpen, expanded, children } = props;
    const dim = shown === false;
    const openTitle = `${expanded === undefined ? 'open' : expanded ? 'fold' : 'unfold'} ${label}`;
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', minHeight: 48, borderBottom: `1px solid ${PANEL_DIVIDER}`, pl: indent ? '20px' : 0 }}>
            {onToggle && shown !== undefined ? <PaneEye shown={shown} label={label} disabled={toggleDisabled} onToggle={onToggle} /> : null}
            <Box
                component="span"
                title={label}
                onClick={onOpen}
                sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: dim ? '#8c8983' : PANEL_TEXT, cursor: onOpen ? 'pointer' : 'default', pl: onToggle ? 0 : '8px' }}
            >
                {label}
            </Box>
            {note ? <Box component="span" sx={{ fontFamily: FONT_FAMILY, fontSize: '13px', color: PANEL_TEXT_DIM, whiteSpace: 'nowrap' }}>{note}</Box> : null}
            {children}
            {onOpen ? (
                <IconButton aria-label={openTitle} aria-expanded={expanded} title={openTitle} onClick={onOpen} sx={{ flex: 'none' }}>
                    {expanded ? <ChevronDownIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
                </IconButton>
            ) : null}
        </Box>
    );
};

/**
 * the browser's select, looking like the fields (its list stays the system's, which suits touch best)
 */
export const PaneSelect = (props: SelectHTMLAttributes<HTMLSelectElement> & { grow?: boolean }) => {
    const { grow = true, ...rest } = props;
    return (
        <Box
            component="select"
            {...rest}
            sx={{
                height: PANE_FIELD_HEIGHT, flex: grow ? 1 : 'none', minWidth: 0, boxSizing: 'border-box', px: '8px', cursor: 'pointer',
                borderRadius: '8px', border: `1px solid ${PANE_FIELD_BORDER}`, background: PANE_FIELD_BACKGROUND, color: PANEL_TEXT,
                fontFamily: UI_FONT_FAMILY, fontSize: '14px', colorScheme: 'dark', outline: 'none',
                '&:focus-visible': { borderColor: ACCENT },
                '&:disabled': { opacity: 0.5, cursor: 'default' },
            }}
        />
    );
};

/**
 * an element that unfolds: a chevron, its title, buttons at the end, and below it its details while open
 */
export function PaneFoldingItem(props: { id: string, kind: string, open: boolean, onToggle: () => void, title: ReactNode, actions?: ReactNode, children: ReactNode }) {
    const { id, kind, open, onToggle, title, actions, children } = props;
    return (
        <Box data-select={`${kind}:${id}`} sx={{ borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', minHeight: 56 }}>
                <IconButton aria-expanded={open} aria-label={open ? 'fold' : 'unfold'} onClick={onToggle} sx={{ flex: 'none' }}>
                    {open ? <ChevronDownIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
                </IconButton>
                <Box onClick={onToggle} sx={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>{title}</Box>
                {actions}
            </Box>
            {open ? <Box sx={{ pl: '48px', pb: '12px' }}>{children}</Box> : null}
        </Box>
    );
}

/**
 * the button that places something on the globe, pressed (amber) while its place is picked on the globe, a click then stops picking
 */
export function PanePickButton(props: { active: boolean, disabled: boolean, idle: string, picking: string, title: string, onClick: () => void }) {
    const { active, disabled, idle, picking, title, onClick } = props;
    return (
        <Button
            fullWidth
            disabled={disabled}
            title={active ? `${picking}, esc stops` : title}
            aria-pressed={active}
            onClick={onClick}
            sx={active ? { borderColor: ACCENT, color: '#f3dc80', backgroundColor: 'rgba(230, 200, 74, 0.16)', '&:hover': { borderColor: ACCENT, backgroundColor: 'rgba(230, 200, 74, 0.24)' } } : undefined}
        >
            {active ? `${picking} · esc stops` : idle}
        </Button>
    );
}
