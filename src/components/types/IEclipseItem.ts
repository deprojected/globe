/**
 * an eclipse added in the layers panel (see EclipseUtil.createItem)
 * a solar eclipse shows its path on the ground, a lunar eclipse the track of the place where the moon stands overhead during the eclipse
 * how eclipses look is part of the style (see ISymbology)
 *
 * @author deprojected
 * @since 09.12.2026
 */
export interface IEclipseItem {
    id: string;
    body: 'solar' | 'lunar';
    /**
     * total, annular (solar only), partial or penumbral (lunar only)
     */
    kind: string;
    /**
     * time of the greatest eclipse in epoch milliseconds
     */
    peak: number;
    visible: boolean;
}
