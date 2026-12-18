import { Theme, createTheme } from "@mui/material";
import { FONT_FAMILY, UI_FONT_FAMILY } from "./FontUtil";
import { ACCENT } from "../components/panelStyles";

/**
 * the colors of the panel's frame
 */
export const PANEL_BACKGROUND = 'rgba(26, 26, 24, 0.94)';
export const PANEL_BORDER = '#33332f';
export const PANEL_DIVIDER = '#2c2c29';
export const PANEL_TEXT = '#e8e6e1';
export const PANEL_TEXT_DIM = '#a3a09a';

/**
 * a card floating over the globe outside the panel (loading, notifications, scene error), in the panel's look
 */
export const FLOAT_CARD_SX = {
    boxSizing: 'border-box',
    padding: '12px 16px',
    backgroundColor: PANEL_BACKGROUND,
    border: `1px solid ${PANEL_BORDER}`,
    borderRadius: '14px',
    boxShadow: '0 10px 30px rgba(0, 0, 0, 0.5)',
    color: PANEL_TEXT,
    fontFamily: UI_FONT_FAMILY,
    fontSize: '14px',
    lineHeight: 1.45,
} as const;

/**
 * the mui theme: dark, with the amber accent of the app
 * the tabs are built from PaneUi on top of it, the theme sets the frame (rail, header) and the mui controls inside
 *
 * @author deprojected
 * @since 05.12.2026
 */
export class ThemeUtil {

    static getTheme(): Theme {

        return createTheme({
            palette: {
                mode: 'dark',
                primary: { main: ACCENT },
                background: { paper: PANEL_BACKGROUND, default: '#07090c' },
                text: { primary: PANEL_TEXT, secondary: PANEL_TEXT_DIM },
                divider: PANEL_DIVIDER,
            },
            typography: {
                fontFamily: UI_FONT_FAMILY,
            },
            shape: {
                borderRadius: 10,
            },
            components: {
                MuiTab: {
                    styleOverrides: {
                        root: {
                            minWidth: 64,
                            minHeight: 60,
                            padding: '6px 4px',
                            fontSize: '11px',
                            fontWeight: 500,
                            textTransform: 'none',
                            color: PANEL_TEXT_DIM,
                            '&.Mui-selected': {
                                color: ACCENT,
                            },
                        },
                    },
                },
                MuiIconButton: {
                    styleOverrides: {
                        root: {
                            color: PANEL_TEXT,
                            width: 44,
                            height: 44,
                        },
                    },
                },
                MuiButton: {
                    defaultProps: {
                        variant: 'outlined',
                        disableElevation: true,
                    },
                    styleOverrides: {
                        root: {
                            minHeight: 44,
                            minWidth: 44,
                            padding: '0 14px',
                            borderRadius: 10,
                            fontSize: '14px',
                            fontWeight: 500,
                            textTransform: 'none',
                            whiteSpace: 'nowrap',
                        },
                        outlined: {
                            color: PANEL_TEXT,
                            borderColor: '#3a3a36',
                            backgroundColor: '#2a2a27',
                            '&:hover': {
                                borderColor: '#55554e',
                                backgroundColor: '#33332f',
                            },
                        },
                    },
                },
                MuiChip: {
                    styleOverrides: {
                        root: {
                            height: 40,
                            borderRadius: 20,
                            fontSize: '14px',
                            fontWeight: 500,
                            color: PANEL_TEXT_DIM,
                        },
                        outlined: {
                            borderColor: '#3a3a36',
                        },
                    },
                },
                MuiSlider: {
                    styleOverrides: {
                        root: {
                            fontFamily: FONT_FAMILY,
                            fontSize: '10px',
                            height: '1px',
                            padding: '10px 0px',
                            marginRight: '12px',
                            '@media (pointer: coarse)': {
                                padding: '10px 0px'
                            }
                        },
                        valueLabel: {
                            fontFamily: FONT_FAMILY,
                            fontSize: '14px',
                            color: PANEL_TEXT,
                            backgroundColor: '#42423a',
                        }
                    },
                },
                MuiTooltip: {
                    styleOverrides: {
                        tooltip: {
                            fontSize: '13px',
                            backgroundColor: '#3a3a35',
                        }
                    }
                },
            },
        });

    }

}

/**
 * below this width the panel is a sheet at the bottom of the screen with its tabs in a bar
 */
export const PHONE_QUERY = '(max-width: 640px)';
