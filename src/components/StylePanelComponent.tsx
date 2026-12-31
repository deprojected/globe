import { Box } from "@mui/material";
import { useState } from "react";
import { ElevationUtil } from "../utils/ElevationUtil";
import { IStyleState } from "../utils/StyleUtil";
import { Pane, PaneColor, PaneFactorRow, PaneGroupHead, PaneLabel, PanePercentRow, PaneRow, PaneSelect, PaneToggleChip } from "./PaneUi";
import StyleItemsComponent from "./StyleItemsComponent";
import { ILayerSettings, TLayerAmountKey, TLayerKey } from "./types/ILayerSettings";

/**
 * the display switches, the rotation is not among them: it changes how the globe moves rather than what is drawn, it is switched in the view tab, nor the storms: they are data laid over it, switched among the items, as are the tints and the waterlines
 */
const LAYER_LABELS: { key: TLayerKey, label: string, title?: string }[] = [
    { key: 'dayNight', label: 'day / night', title: 'off: daylight everywhere, lit evenly from the viewer\'s side' },
    { key: 'terminator', label: 'terminator' },
    { key: 'atmosphere', label: 'atmosphere' },
    { key: 'gloss', label: 'gloss', title: 'the globe varnished, with the reflections of lamps, only while day / night is off; off: dull like paper' },
    { key: 'axis', label: 'axis', title: 'the earth\'s axis on the globe, the sun\'s daily path on the flat disc' },
];

/**
 * the display sliders in percent, the relief is not among them: it is shown as its exaggeration, nor the tints and the waterlines: they are items
 */
const AMOUNT_LABELS: { key: Exclude<TLayerAmountKey, 'reliefHeight' | 'tints' | 'waterlines'>, label: string, title: string }[] = [
    { key: 'reliefShading', label: 'shading', title: 'light and shadow on the slopes of the terrain' },
    { key: 'wash', label: 'wash', title: 'the color image washed out towards a faint base of the wash color' },
    { key: 'grain', label: 'grain', title: 'the ground uneven like old paper, with blotches and a fine grain' },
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
                                <PaneRow>
                                    <PaneLabel title="what is written over the scene and into captured frames: the instruments of the view with title, time and moon, or a cartouche, the framed title of an old map, with title, time and moon">frame info</PaneLabel>
                                    <PaneSelect aria-label="frame info" value={layers.cartouche ? 'cartouche' : 'instruments'} onChange={e => onLayersChange({ ...layers, cartouche: e.target.value === 'cartouche' })}>
                                        <option value="instruments">instruments</option>
                                        <option value="cartouche">cartouche</option>
                                    </PaneSelect>
                                </PaneRow>
                            </Box>
                        ) : null}
                    </>
                )}
            />
        </Pane>
    );

}

export default StylePanelComponent;
