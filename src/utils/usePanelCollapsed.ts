import { useState } from "react";

/**
 * the collapsible panels, each remembers its own state
 */
export type TPanel = 'view' | 'flights' | 'keyframes';

const storageKey = (panel: TPanel) => `globe.panel.${panel}.v1`;

/**
 * collapsed state of a panel, remembered in local storage
 * panels start collapsed, so the first visit shows a clean view of the globe, afterwards the last state is restored
 *
 * @author deprojected
 * @since 05.12.2026
 */
export const usePanelCollapsed = (panel: TPanel): [boolean, (collapsed: boolean) => void] => {

    const [collapsed, setCollapsedState] = useState<boolean>(() => {
        try {
            return window.localStorage.getItem(storageKey(panel)) !== 'open';
        } catch {
            return true;
        }
    });

    const setCollapsed = (value: boolean) => {
        setCollapsedState(value);
        try {
            window.localStorage.setItem(storageKey(panel), value ? 'collapsed' : 'open');
        } catch {
            // storage unavailable, the state is kept until reload
        }
    };

    return [collapsed, setCollapsed];

};
