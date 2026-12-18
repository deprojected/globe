import { Box, InputBase, InputBaseProps, Slider, SliderProps, Typography } from "@mui/material";
import { ReactNode } from "react";
import { FONT_FAMILY, UI_FONT_FAMILY } from "../utils/FontUtil";
import { PANEL_TEXT, PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { ACCENT } from "./panelStyles";

/**
 * the building blocks of the panel's tabs, sized for touch: rows of at least 44px, fields of 40px
 * the tabs not rebuilt yet still use the inline styles of panelStyles
 *
 * @author deprojected
 * @since 18.12.2026
 */

export const PANE_ROW_HEIGHT = 44;
export const PANE_FIELD_HEIGHT = 40;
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
