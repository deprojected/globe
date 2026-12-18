import { Badge, Box, IconButton, Tab, Tabs, Tooltip, Typography } from "@mui/material";
import { ReactElement, ReactNode } from "react";
import { FONT_FAMILY, UI_FONT_FAMILY } from "../utils/FontUtil";
import { PANEL_BACKGROUND, PANEL_BORDER, PANEL_DIVIDER, PANEL_TEXT } from "../utils/ThemeUtil";
import { TPanelTab } from "../utils/usePanelState";
import { CaptureIcon, CenterIcon, ContentIcon, FoldIcon, HelpIcon, ScreenshotIcon, StyleIcon, UnfoldIcon, ViewIcon } from "./PanelIcons";

export interface IPanelProps {
    tab: TPanelTab;
    /**
     * false while the panel is folded to its rail
     */
    open: boolean;
    /**
     * show a tab (the panel opens)
     */
    onTabChange: (tab: TPanelTab) => void;
    onOpenChange: (open: boolean) => void;
    /**
     * the content of each tab, all stay mounted (hidden while another tab is shown), so they keep their state
     */
    panes: Record<TPanelTab, ReactNode>;
    /**
     * rows pinned below the content of a tab, outside its scrolling (i.e. the styles below the style tab), kept mounted like the panes
     */
    footers?: Partial<Record<TPanelTab, ReactNode>>;
    /**
     * true while a keyframe sequence renders: the capture tab is marked, center and screenshot are disabled
     */
    renderActive: boolean;
    onCenter: () => void;
    onScreenshot: () => void;
}

const MAIN_TABS: { tab: TPanelTab, label: string, icon: ReactElement }[] = [
    { tab: 'view', label: 'View', icon: <ViewIcon /> },
    { tab: 'style', label: 'Style', icon: <StyleIcon /> },
    { tab: 'content', label: 'Content', icon: <ContentIcon /> },
    { tab: 'capture', label: 'Capture', icon: <CaptureIcon /> },
];

const TITLES: Record<TPanelTab, string> = {
    view: 'View',
    style: 'Style',
    content: 'Content',
    capture: 'Capture',
    help: 'Help',
};

const RAIL_WIDTH = 72;
const CONTENT_WIDTH = 380;
const MARGIN = 12;

/**
 * the one panel of the app: a rail of tabs (view, style, content, capture, help at the bottom) and the shown tab with a header (its title, center and screenshot)
 * the rail stays when the panel is folded, a click on the shown tab folds it too
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 18.12.2026
 */
function PanelComponent(props: IPanelProps) {

    const { tab, open, onTabChange, onOpenChange, panes, footers = {}, renderActive, onCenter, onScreenshot } = props;

    /**
     * a click on a tab shows it, on the tab already shown it folds the panel
     */
    const clickTab = (clicked: TPanelTab) => {
        if (clicked === tab && open) {
            onOpenChange(false);
        } else {
            onTabChange(clicked);
        }
    };

    const tabSx = { width: RAIL_WIDTH };

    return (
        <Box
            component="aside"
            aria-label="panel"
            sx={{
                position: 'absolute',
                left: MARGIN,
                top: MARGIN,
                bottom: MARGIN,
                maxWidth: `calc(100% - ${2 * MARGIN}px)`,
                display: 'flex',
                backgroundColor: PANEL_BACKGROUND,
                border: `1px solid ${PANEL_BORDER}`,
                borderRadius: '16px',
                boxShadow: '0 10px 40px rgba(0, 0, 0, 0.5)',
                overflow: 'hidden',
                zIndex: 10,
            }}
        >

            {/* the rail */}
            <Box component="nav" aria-label="tabs" sx={{ width: RAIL_WIDTH, flex: 'none', display: 'flex', flexDirection: 'column', borderRight: `1px solid ${PANEL_DIVIDER}`, py: 1 }}>
                <Tabs
                    orientation="vertical"
                    value={open && tab !== 'help' ? tab : false}
                    aria-label="tabs"
                >
                    {MAIN_TABS.map(t => (
                        <Tab
                            key={t.tab}
                            value={t.tab}
                            label={t.label}
                            icon={t.tab === 'capture' ? <Badge color="error" variant="dot" invisible={!renderActive}>{t.icon}</Badge> : t.icon}
                            sx={tabSx}
                            onClick={() => clickTab(t.tab)}
                        />
                    ))}
                </Tabs>
                <Box sx={{ flex: 1 }} />
                <Tabs orientation="vertical" value={open && tab === 'help' ? 'help' : false} aria-label="help">
                    <Tab value="help" label="Help" icon={<HelpIcon />} sx={tabSx} onClick={() => clickTab('help')} />
                </Tabs>
                <Tooltip title={open ? 'fold the panel' : 'open the panel'} placement="right">
                    <IconButton sx={{ alignSelf: 'center', mt: 0.5 }} aria-label={open ? 'fold the panel' : 'open the panel'} onClick={() => onOpenChange(!open)}>
                        {open ? <FoldIcon /> : <UnfoldIcon />}
                    </IconButton>
                </Tooltip>
            </Box>

            {/* the shown tab, hidden (not unmounted) while folded */}
            <Box sx={{ width: CONTENT_WIDTH, maxWidth: `calc(100vw - ${2 * MARGIN + RAIL_WIDTH + 2}px)`, display: open ? 'flex' : 'none', flexDirection: 'column', minHeight: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, pl: 2.5, pr: 1, py: 1, borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
                    <Typography component="h1" sx={{ flex: 1, fontSize: '18px', fontWeight: 600, color: PANEL_TEXT, margin: 0 }}>{TITLES[tab]}</Typography>
                    <Tooltip title="center the globe in the view: the camera target goes back to the globe's center (right drag moves it away), a tilted flat disk is moved until its outline is centered on screen">
                        <span>
                            <IconButton aria-label="center the globe" disabled={renderActive} onClick={onCenter}><CenterIcon /></IconButton>
                        </span>
                    </Tooltip>
                    <Tooltip title="screenshot: save the current view as a PNG [p]">
                        <span>
                            <IconButton aria-label="screenshot" disabled={renderActive} onClick={onScreenshot}><ScreenshotIcon /></IconButton>
                        </span>
                    </Tooltip>
                </Box>
                <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2, pt: 1, pb: 2, fontFamily: FONT_FAMILY, fontSize: '11px', lineHeight: '17px', color: '#e6e6e6' }}>
                    {(Object.keys(panes) as TPanelTab[]).map(key => (
                        <Box key={key} role="tabpanel" aria-label={TITLES[key]} sx={{ display: key === tab ? 'block' : 'none' }}>
                            {panes[key]}
                        </Box>
                    ))}
                </Box>
                {(Object.keys(footers) as TPanelTab[]).map(key => (
                    <Box key={key} sx={{ display: key === tab ? 'block' : 'none', px: 2, py: 1.5, borderTop: `1px solid ${PANEL_DIVIDER}`, background: '#1f1f1d', borderBottomRightRadius: 16, fontFamily: UI_FONT_FAMILY, fontSize: '14px', color: PANEL_TEXT }}>
                        {footers[key]}
                    </Box>
                ))}
            </Box>

        </Box>
    );

}

export default PanelComponent;
