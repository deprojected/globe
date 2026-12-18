import { Box } from "@mui/material";
import { useState } from "react";
import { IKeyframeSample } from "../utils/IKeyframe";
import { ISceneSelection } from "../utils/SceneSelectUtil";
import { IStyleState } from "../utils/StyleUtil";
import { useWindIndex, useWindLevels, WindUtil } from "../utils/WindUtil";
import { Pane, PaneColor, PaneGroupHead, PanePercentRow, PaneToggleChip } from "./PaneUi";
import StyleItemsComponent from "./StyleItemsComponent";
import { ILayerSettings, TLayerAmountKey, TLayerKey } from "./types/ILayerSettings";

/**
 * the display switches, the rotation is not among them: it changes how the globe moves rather than what is drawn, it is switched in the view tab
 */
const LAYER_LABELS: { key: TLayerKey, label: string, title?: string }[] = [
    { key: 'dayNight', label: 'day / night', title: 'off: daylight everywhere, lit evenly from the viewer\'s side' },
    { key: 'terminator', label: 'terminator' },
    { key: 'atmosphere', label: 'atmosphere' },
    { key: 'axis', label: 'axis', title: 'the earth\'s axis on the globe, the sun\'s daily path on the flat disc' },
    { key: 'storms', label: 'storms', title: 'storms as on a radar map, where they were fetched with the wind (not part of styles)' },
    { key: 'wind', label: 'wind', title: 'the particles of the wind wherever it was fetched for the instant, each level as set under items › wind' },
];

/**
 * the display sliders, in percent
 */
const AMOUNT_LABELS: { key: TLayerAmountKey, label: string, title: string }[] = [
    { key: 'reliefHeight', label: 'relief', title: 'height of the terrain, scaled around sea level (100 % is already exaggerated, about 11 times)' },
    { key: 'reliefShading', label: 'shading', title: 'light and shadow on the slopes of the terrain' },
    { key: 'wash', label: 'wash', title: 'the color image washed out towards a faint base of the wash color' },
];

export interface IStylePanelProps {
    /**
     * true while a keyframe sequence renders
     */
    renderActive: boolean;
    /**
     * apply (parts of) a state to the scene, without capturing (i.e. the instant of an eclipse)
     */
    onApply: (state: Partial<IKeyframeSample>) => void;
    layers: ILayerSettings;
    onLayersChange: (layers: ILayerSettings) => void;
    /**
     * what a style decides about (see StyleUtil), the look and the visibility of the content are edited here
     */
    styleState: IStyleState;
    onStyleStateChange: (change: Partial<IStyleState>) => void;
    /**
     * what could not be stored in the browser (i.e. "eclipses"), lost on reload
     */
    unstored: string[];
    /**
     * an eclipse clicked on the globe, its page opens in the items
     */
    selectRequest?: ISceneSelection & { count: number };
    /**
     * the color of the wind's particles where a level sets none, by the base (see WindUtil.toTrailColor)
     */
    windAutoColor: number;
}

/**
 * the style tab of the panel: the display settings (folding) and the look and visibility of the items, the styles themselves are chosen and saved in the row pinned below (see StyleSectionComponent)
 * display settings are not part of keys, they apply to every frame, they are part of a style (but the storms)
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 18.12.2026
 */
function StylePanelComponent(props: IStylePanelProps) {

    const { renderActive, onApply, layers, onLayersChange, styleState, onStyleStateChange, unstored, selectRequest, windAutoColor } = props;

    // the storms can only be switched where the wind was fetched with the reflectivity, the wind where any was fetched (see WindUtil)
    const windIndex = useWindIndex();
    const windLevels = useWindLevels();
    const available = LAYER_LABELS.filter(({ key }) => key === 'storms' ? WindUtil.hasStorms(windIndex) : key === 'wind' ? windLevels.length > 0 : true);

    const [displayOpen, setDisplayOpen] = useState<boolean>(true);
    const displayNote = `${available.filter(({ key }) => layers[key]).length} on · relief ${Math.round(layers.reliefHeight * 100)} %`;

    return (
        <Pane>
            <StyleItemsComponent
                state={styleState}
                onChange={onStyleStateChange}
                layers={layers}
                windAutoColor={windAutoColor}
                unstored={unstored}
                selectRequest={selectRequest}
                onApply={onApply}
                renderActive={renderActive}
                listHead={(
                    <>
                        <Box sx={{ height: 8 }} />
                        <PaneGroupHead open={displayOpen} title="display" note={displayNote} onToggle={() => setDisplayOpen(open => !open)} />
                        {displayOpen ? (
                            <Box sx={{ pb: '6px' }}>
                                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px', pt: '10px', pb: '4px' }}>
                                    {available.map(({ key, label, title }) => (
                                        <PaneToggleChip key={key} label={label} title={title} on={layers[key]} onToggle={() => onLayersChange({ ...layers, [key]: !layers[key] })} />
                                    ))}
                                </Box>
                                {AMOUNT_LABELS.map(({ key, label, title }) => (
                                    <PanePercentRow
                                        key={key}
                                        label={label}
                                        title={title}
                                        value={layers[key]}
                                        onChange={value => onLayersChange({ ...layers, [key]: value })}
                                        before={key === 'wash' ? (
                                            <PaneColor
                                                label="wash color"
                                                title="the color the image is washed out towards: white for a bright base, i.e. parchment or a dark slate for others"
                                                value={layers.washColor}
                                                onChange={washColor => onLayersChange({ ...layers, washColor })}
                                            />
                                        ) : undefined}
                                    />
                                ))}
                            </Box>
                        ) : null}
                    </>
                )}
            />
        </Pane>
    );

}

export default StylePanelComponent;
