import { Box, Switch } from "@mui/material";
import { useState } from "react";
import { ElevationUtil } from "../utils/ElevationUtil";
import { IStyleState } from "../utils/StyleUtil";
import { Pane, PaneColor, PaneFactorRow, PaneGroupHead, PanePercentRow, PaneRow, PaneToggleChip } from "./PaneUi";
import StyleItemsComponent from "./StyleItemsComponent";
import { ILayerSettings, TLayerAmountKey, TLayerKey } from "./types/ILayerSettings";

/**
 * the display switches, the rotation is not among them: it changes how the globe moves rather than what is drawn, it is switched in the view tab, nor the storms: they are data laid over it, switched among the items
 */
const LAYER_LABELS: { key: TLayerKey, label: string, title?: string }[] = [
    { key: 'dayNight', label: 'day / night', title: 'off: daylight everywhere, lit evenly from the viewer\'s side' },
    { key: 'terminator', label: 'terminator' },
    { key: 'atmosphere', label: 'atmosphere' },
    { key: 'axis', label: 'axis', title: 'the earth\'s axis on the globe, the sun\'s daily path on the flat disc' },
];

/**
 * the display sliders in percent, the relief is not among them: it is shown as its exaggeration
 */
const AMOUNT_LABELS: { key: Exclude<TLayerAmountKey, 'reliefHeight'>, label: string, title: string }[] = [
    { key: 'reliefShading', label: 'shading', title: 'light and shadow on the slopes of the terrain' },
    { key: 'wash', label: 'wash', title: 'the color image washed out towards a faint base of the wash color' },
    { key: 'tints', label: 'tints', title: 'the ground colored by its elevation as in a physical atlas: green lowlands, yellow and brown up to white peaks, darker blues in deeper water, 0 % for none' },
];

export interface IStylePanelProps {
    layers: ILayerSettings;
    onLayersChange: (layers: ILayerSettings) => void;
    /**
     * what a style decides about (see StyleUtil), the look and the visibility of the content are edited here
     */
    styleState: IStyleState;
    onStyleStateChange: (change: Partial<IStyleState>) => void;
    /**
     * open the page of a geojson layer in the items (from the content tab)
     */
    layerRequest?: { id: string, count: number };
    /**
     * the color of the wind's particles where a level sets none, by the base (see WindUtil.toTrailColor)
     */
    windAutoColor: number;
}

/**
 * the style tab of the panel: the display settings (folding) and the look and visibility of the items, the styles themselves are chosen and saved in the row pinned below (see StyleSectionComponent)
 * display settings are not part of keys, they apply to every frame, they are part of a style
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 18.12.2026
 */
function StylePanelComponent(props: IStylePanelProps) {

    const { layers, onLayersChange, styleState, onStyleStateChange, layerRequest, windAutoColor } = props;

    const [displayOpen, setDisplayOpen] = useState<boolean>(true);
    const displayNote = `${LAYER_LABELS.filter(({ key }) => layers[key]).length} on · relief ${ElevationUtil.toExaggeration(layers.reliefHeight)}×`;

    return (
        <Pane>
            <StyleItemsComponent
                state={styleState}
                onChange={onStyleStateChange}
                windAutoColor={windAutoColor}
                layerRequest={layerRequest}
                listHead={(
                    <>
                        <Box sx={{ height: 8 }} />
                        <PaneGroupHead open={displayOpen} title="display" note={displayNote} onToggle={() => setDisplayOpen(open => !open)} />
                        {displayOpen ? (
                            <Box sx={{ pb: '6px' }}>
                                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px', pt: '10px', pb: '4px' }}>
                                    {LAYER_LABELS.map(({ key, label, title }) => (
                                        <PaneToggleChip key={key} label={label} title={title} on={layers[key]} onToggle={() => onLayersChange({ ...layers, [key]: !layers[key] })} />
                                    ))}
                                </Box>
                                <PaneFactorRow
                                    label="relief"
                                    title="how many times higher than in nature the terrain is drawn, scaled around sea level: 1 is to scale, 0 flat"
                                    value={ElevationUtil.toExaggeration(layers.reliefHeight)}
                                    max={ElevationUtil.toExaggeration(1)}
                                    onChange={exaggeration => onLayersChange({ ...layers, reliefHeight: ElevationUtil.toReliefHeight(exaggeration) })}
                                />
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
                                {layers.tints > 0 ? (
                                    <PaneRow>
                                        <Box component="label" htmlFor="style-tint-key" sx={{ flex: 1, cursor: 'pointer' }} title="which color stands for which elevation, on the left of the frame, also in captured frames">key of the tints</Box>
                                        <Switch id="style-tint-key" checked={layers.tintKey} onChange={e => onLayersChange({ ...layers, tintKey: e.target.checked })} />
                                    </PaneRow>
                                ) : null}
                            </Box>
                        ) : null}
                    </>
                )}
            />
        </Pane>
    );

}

export default StylePanelComponent;
