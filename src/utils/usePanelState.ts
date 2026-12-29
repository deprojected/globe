import { useState } from "react";

/**
 * the tabs of the panel, help is drawn apart from the others at the bottom of the rail
 */
export type TPanelTab = 'view' | 'style' | 'content' | 'tools' | 'capture' | 'help';

export interface IPanelState {
    tab: TPanelTab;
    /**
     * false while the panel is folded to its rail
     */
    open: boolean;
}

const STORAGE_KEY = 'globe.panel.v2';
/**
 * set by the welcome card of earlier versions once it was dismissed: such a visitor has seen the app before
 */
const LEGACY_WELCOME_KEY = 'globe.welcome.v1';
const TABS: TPanelTab[] = ['view', 'style', 'content', 'tools', 'capture', 'help'];

/**
 * the state stored last, else the help for a first visit (the view for a visitor of an earlier version)
 */
const load = (): IPanelState => {
    try {
        const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
        if (stored && TABS.includes(stored.tab) && typeof stored.open === 'boolean') {
            return { tab: stored.tab, open: stored.open };
        }
        const seenBefore = window.localStorage.getItem(LEGACY_WELCOME_KEY) === 'dismissed';
        return seenBefore ? { tab: 'view', open: true } : { tab: 'help', open: true };
    } catch {
        return { tab: 'help', open: true };
    }
};

const save = (state: IPanelState) => {
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        // storage unavailable, the state is kept until reload
    }
};

/**
 * the tab of the panel and whether it is open, remembered in local storage
 * the first visit opens the help
 *
 * @author deprojected
 * @since 18.12.2026
 */
export const usePanelState = (): [IPanelState, (tab: TPanelTab) => void, (open: boolean) => void] => {

    const [state, setState] = useState<IPanelState>(load);

    const change = (next: IPanelState) => {
        setState(next);
        save(next);
    };

    /**
     * show a tab, the panel opens if it is folded
     */
    const setTab = (tab: TPanelTab) => change({ tab, open: true });
    const setOpen = (open: boolean) => change({ ...state, open });

    return [state, setTab, setOpen];

};
