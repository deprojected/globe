import { Badge, Box, Button, ButtonBase, IconButton, Tab, Tabs, Tooltip, Typography, useMediaQuery } from "@mui/material";
import { ReactElement, ReactNode, useState } from "react";
import { FONT_FAMILY, UI_FONT_FAMILY } from "../utils/FontUtil";
import { PANEL_BACKGROUND, PANEL_BORDER, PANEL_DIVIDER, PANEL_TEXT, PHONE_QUERY } from "../utils/ThemeUtil";
import { TPanelTab } from "../utils/usePanelState";
import { CaptureIcon, CenterIcon, ContentIcon, FoldIcon, HelpIcon, ScreenshotIcon, StyleIcon, ToolsIcon, UnfoldIcon, ViewIcon, ZoomFullIcon } from "./PanelIcons";

export interface IPanelProps {
    tab: TPanelTab;
    /**
     * false while the panel is folded to its rail (on a phone: the sheet to its peek)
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
     * true while a keyframe sequence renders: the capture tab is marked, center, zoom full and screenshot are disabled
     */
    renderActive: boolean;
    onCenter: () => void;
    onZoomFull: () => void;
    onScreenshot: () => void;
    /**
     * shown on a phone while the sheet is folded to its peek (i.e. the time with buttons to move it)
     */
    peek?: ReactNode;
    /**
     * on a phone, what to tap while a place is picked on the globe: the sheet folds to its peek, a banner shows it with a button to cancel
     */
    picking?: string;
    onCancelPicking?: () => void;
    /**
     * the text of that button, "done" where nothing is lost by it
     */
    cancelText?: string;
    /**
     * on a phone, buttons in the banner while picking, in place of its cancel button (there is one in the sheet too)
     */
    pickingActions?: ReactNode;
}

const MAIN_TABS: { tab: TPanelTab, label: string, icon: ReactElement }[] = [
    { tab: 'view', label: 'View', icon: <ViewIcon /> },
    { tab: 'style', label: 'Style', icon: <StyleIcon /> },
    { tab: 'content', label: 'Content', icon: <ContentIcon /> },
    { tab: 'tools', label: 'Tools', icon: <ToolsIcon /> },
    { tab: 'capture', label: 'Capture', icon: <CaptureIcon /> },
];
const ALL_TABS = [...MAIN_TABS, { tab: 'help' as TPanelTab, label: 'Help', icon: <HelpIcon /> }];

const TITLES: Record<TPanelTab, string> = {
    view: 'View',
    style: 'Style',
    content: 'Content',
    tools: 'Tools',
    capture: 'Capture',
    help: 'Help',
};

const RAIL_WIDTH = 72;
const CONTENT_WIDTH = 380;
const MARGIN = 12;
const PICK_COLOR = '#e6c84a';
const PICK_TEXT = '#f3dc80';

/**
 * the one panel of the app: a rail of tabs (view, style, content, tools, capture, help at the bottom) and the shown tab with a header (its title, center and screenshot)
 * the rail stays when the panel is folded, a click on the shown tab folds it too
 * on a phone it is a sheet at the bottom with the tabs in a bar below it, folded to a peek (the time), opened halfway or (a tap on its handle) to most of the screen
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 18.12.2026
 */
function PanelComponent(props: IPanelProps) {

    const { tab, open, onTabChange, onOpenChange, panes, footers = {}, renderActive, onCenter, onZoomFull, onScreenshot, peek, picking, onCancelPicking, cancelText = 'cancel', pickingActions } = props;

    const phone = useMediaQuery(PHONE_QUERY);
    /**
     * on a phone, whether the open sheet covers most of the screen (else about half of it)
     */
    const [full, setFull] = useState<boolean>(false);

    /**
     * a click on a tab shows it, on the tab already shown it folds the panel
     */
    const clickTab = (clicked: TPanelTab) => {
        if (picking) {
            onCancelPicking?.();
        }
        if (clicked === tab && open && !picking) {
            onOpenChange(false);
        } else {
            onTabChange(clicked);
        }
    };

    const tabIcon = (t: { tab: TPanelTab, icon: ReactElement }) => t.tab === 'capture' ? <Badge color="error" variant="dot" invisible={!renderActive}>{t.icon}</Badge> : t.icon;

    const header = (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, pl: 2.5, pr: 1, py: phone ? 0.25 : 1, borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
            <Typography component="h1" sx={{ flex: 1, fontSize: '18px', fontWeight: 600, color: PANEL_TEXT, margin: 0 }}>{TITLES[tab]}</Typography>
            <Tooltip title="center the globe in the view: the camera target goes back to the globe's center (right drag moves it away), a tilted flat disk is moved until its outline is centered on screen">
                <span>
                    <IconButton aria-label="center the globe" disabled={renderActive} onClick={onCenter}><CenterIcon /></IconButton>
                </span>
            </Tooltip>
            <Tooltip title="zoom full: show the whole globe, centered, from the same direction">
                <span>
                    <IconButton aria-label="zoom to the full globe" disabled={renderActive} onClick={onZoomFull}><ZoomFullIcon /></IconButton>
                </span>
            </Tooltip>
            <Tooltip title="screenshot: save the current view as a PNG [p]">
                <span>
                    <IconButton aria-label="screenshot" disabled={renderActive} onClick={onScreenshot}><ScreenshotIcon /></IconButton>
                </span>
            </Tooltip>
        </Box>
    );

    const content = (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2, pt: 1, pb: 2, fontFamily: FONT_FAMILY, fontSize: '11px', lineHeight: '17px', color: '#e6e6e6' }}>
            {(Object.keys(panes) as TPanelTab[]).map(key => (
                <Box key={key} role="tabpanel" aria-label={TITLES[key]} sx={{ display: key === tab ? 'block' : 'none' }}>
                    {panes[key]}
                </Box>
            ))}
        </Box>
    );

    const footerRows = (Object.keys(footers) as TPanelTab[]).map(key => (
        <Box key={key} sx={{ display: key === tab ? 'block' : 'none', px: 2, py: 1.5, borderTop: `1px solid ${PANEL_DIVIDER}`, background: '#1f1f1d', borderBottomRightRadius: phone ? 0 : 16, fontFamily: UI_FONT_FAMILY, fontSize: '14px', color: PANEL_TEXT }}>
            {footers[key]}
        </Box>
    ));

    if (phone) {

        const peeking = !open || !!picking;
        const fabSx = { position: 'absolute', right: 14, width: 48, height: 48, border: `1px solid ${PANEL_BORDER}`, backgroundColor: 'rgba(26, 26, 24, 0.9)', zIndex: 10, '&:hover': { backgroundColor: 'rgba(40, 40, 37, 0.95)' } } as const;

        return (
            <>
                {picking ? (
                    <Box role="status" sx={{ position: 'absolute', left: 14, right: 14, top: 14, display: 'flex', alignItems: 'center', gap: 1.25, p: '6px 6px 6px 16px', borderRadius: '16px', backgroundColor: 'rgba(26, 26, 24, 0.95)', border: `1px solid ${PICK_COLOR}`, zIndex: 11, fontFamily: UI_FONT_FAMILY }}>
                        <Box component="span" sx={{ flex: 1, fontSize: '15px', color: PICK_TEXT }}>{picking}</Box>
                        {pickingActions ?? <Button onClick={onCancelPicking}>{cancelText}</Button>}
                    </Box>
                ) : peeking ? (
                    <>
                        <IconButton sx={{ ...fabSx, top: 14 }} aria-label="center the globe" disabled={renderActive} onClick={onCenter}><CenterIcon /></IconButton>
                        <IconButton sx={{ ...fabSx, top: 72 }} aria-label="zoom to the full globe" disabled={renderActive} onClick={onZoomFull}><ZoomFullIcon /></IconButton>
                        <IconButton sx={{ ...fabSx, top: 130 }} aria-label="screenshot" disabled={renderActive} onClick={onScreenshot}><ScreenshotIcon /></IconButton>
                    </>
                ) : null}
                <Box
                    component="aside"
                    aria-label="panel"
                    sx={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: 0,
                        height: peeking ? undefined : full ? '88dvh' : '52dvh',
                        display: 'flex',
                        flexDirection: 'column',
                        backgroundColor: 'rgba(26, 26, 24, 0.97)',
                        borderTop: `1px solid ${PANEL_BORDER}`,
                        borderRadius: '20px 20px 0 0',
                        boxShadow: '0 -10px 40px rgba(0, 0, 0, 0.5)',
                        zIndex: 10,
                    }}
                >
                    {/* the handle: a tap opens a folded sheet, else switches between half and most of the screen */}
                    <ButtonBase
                        aria-label={peeking ? 'open the sheet' : full ? 'make the sheet smaller' : 'make the sheet larger'}
                        disabled={!!picking}
                        sx={{ flex: 'none', height: 22, width: '100%', borderRadius: '20px 20px 0 0' }}
                        onClick={() => peeking ? onOpenChange(true) : setFull(!full)}
                    >
                        <Box sx={{ width: 40, height: 5, borderRadius: '3px', backgroundColor: '#55554f' }} />
                    </ButtonBase>
                    {peeking ? (
                        <Box sx={{ px: 1.75, pb: 1, fontFamily: UI_FONT_FAMILY, fontSize: '15px', color: PANEL_TEXT }}>
                            {picking ? (
                                <Button fullWidth onClick={onCancelPicking} sx={{ borderColor: PICK_COLOR, backgroundColor: 'rgba(230, 200, 74, 0.16)', color: PICK_TEXT }}>{picking} · {cancelText}</Button>
                            ) : peek}
                        </Box>
                    ) : null}
                    {/* the shown tab, hidden (not unmounted) while folded */}
                    <Box sx={{ flex: 1, minHeight: 0, display: peeking ? 'none' : 'flex', flexDirection: 'column' }}>
                        {header}
                        {content}
                        {footerRows}
                    </Box>
                    <Tabs
                        value={open && !picking ? tab : false}
                        variant="fullWidth"
                        aria-label="tabs"
                        sx={{ flex: 'none', borderTop: `1px solid ${PANEL_DIVIDER}`, pb: 'env(safe-area-inset-bottom)', '& .MuiTabs-indicator': { top: 0, bottom: 'auto' } }}
                    >
                        {ALL_TABS.map(t => (
                            <Tab key={t.tab} value={t.tab} label={t.label} icon={tabIcon(t)} sx={{ minWidth: 0, px: 0.5 }} onClick={() => clickTab(t.tab)} />
                        ))}
                    </Tabs>
                </Box>
            </>
        );

    }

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
                        <Tab key={t.tab} value={t.tab} label={t.label} icon={tabIcon(t)} sx={tabSx} onClick={() => clickTab(t.tab)} />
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
                {header}
                {content}
                {footerRows}
            </Box>

        </Box>
    );

}

export default PanelComponent;
