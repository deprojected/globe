import { useState, useSyncExternalStore } from "react";

/**
 * the collapsible panels, each remembers its own state
 */
export type TPanel = 'view' | 'features' | 'keyframes';

const storageKey = (panel: TPanel) => `globe.panel.${panel}.v1`;

/**
 * stacking order of the panels, back to front
 * on small screens panels overlap, an opened panel comes to the front, a collapsed one goes to the back (so the open button of the other panel is reachable again)
 * starts in render order, which was the stacking before
 */
let panelStack: TPanel[] = ['view', 'features', 'keyframes'];
const stackListeners = new Set<() => void>();

/**
 * z-index of the backmost panel, the frontmost gets 10, which equals the toolbar (rendered later, so it stays on top)
 * all values stay above the capture frame (5) and below loading, welcome and help (15+)
 */
const Z_INDEX_BACK = 8;

const movePanel = (panel: TPanel, toFront: boolean) => {
    const others = panelStack.filter(p => p !== panel);
    const next = toFront ? [...others, panel] : [panel, ...others];
    if (next.some((p, i) => p !== panelStack[i])) {
        panelStack = next;
        stackListeners.forEach(listener => listener());
    }
};

const subscribeStack = (listener: () => void) => {
    stackListeners.add(listener);
    return () => {
        stackListeners.delete(listener);
    };
};

/**
 * collapsed state of a panel, remembered in local storage, and its z-index
 * panels start collapsed, so the first visit shows a clean view of the globe, afterwards the last state is restored
 *
 * @author deprojected
 * @since 05.12.2026
 */
export const usePanelCollapsed = (panel: TPanel): [boolean, (collapsed: boolean) => void, number] => {

    const [collapsed, setCollapsedState] = useState<boolean>(() => {
        try {
            return window.localStorage.getItem(storageKey(panel)) !== 'open';
        } catch {
            return true;
        }
    });

    const zIndex = Z_INDEX_BACK + useSyncExternalStore(subscribeStack, () => panelStack.indexOf(panel));

    const setCollapsed = (value: boolean) => {
        setCollapsedState(value);
        movePanel(panel, !value);
        try {
            window.localStorage.setItem(storageKey(panel), value ? 'collapsed' : 'open');
        } catch {
            // storage unavailable, the state is kept until reload
        }
    };

    return [collapsed, setCollapsed, zIndex];

};
