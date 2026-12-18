import { Slider } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { IKeyframeSample } from "../utils/IKeyframe";
import { ILayerSettings, TLayerAmountKey, TLayerKey } from "./types/ILayerSettings";
import { useWindIndex, WindUtil } from "../utils/WindUtil";
import { IStyle, IStyleState } from "../utils/StyleUtil";
import { ISceneSelection } from "../utils/SceneSelectUtil";
import StyleSectionComponent from "./StyleSectionComponent";
import StyleItemsComponent from "./StyleItemsComponent";
import { CHECKBOX_STYLE, COLOR_INPUT_STYLE, NUMBER_INPUT_STYLE, ROW_STYLE, SECTION_STYLE, SLIDER_SX, toRowTitleStyle } from "./panelStyles";

/**
 * the display checkboxes, the rotation is not among them: it changes how the globe moves rather than what is drawn, it is switched in the view tab
 */
const LAYER_LABELS: { key: TLayerKey, label: string }[] = [
    { key: 'dayNight', label: 'day / night' },
    { key: 'terminator', label: 'terminator' },
    { key: 'atmosphere', label: 'atmosphere' },
    { key: 'axis', label: 'axis' },
    { key: 'storms', label: 'storms' },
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
     * an eclipse clicked on the globe, chosen in the style's items (the tab and the section open)
     */
    selectRequest?: ISceneSelection & { count: number };
    /**
     * the color of the wind's particles where a level sets none, by the base (see WindUtil.toTrailColor)
     */
    windAutoColor: number;
    onApplyStyle: (style: IStyle) => void;
}

const labelStyle = toRowTitleStyle('60px');
/**
 * checkboxes start where the slider tracks below them start (the sliders have a margin of this width, so their thumbs stay inside the row)
 */
const CHECKBOX_INSET = '6px';
const toCssColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
const fromCssColor = (color: string): number => parseInt(color.substring(1), 16);

/**
 * a number field in percent for a value 0..1, next to its slider, as wide as the fields of curvature and camera angles
 * edited locally, applied on blur or enter (clamped to 0..100, whole percent), the slider's changes show while not editing
 */
function PercentField(props: { value: number, onChange: (value: number) => void }) {
    const { value, onChange } = props;
    const [input, setInput] = useState<string>(String(Math.round(value * 100)));
    const editingRef = useRef<boolean>(false);
    useEffect(() => {
        if (!editingRef.current) {
            setInput(String(Math.round(value * 100)));
        }
    }, [value]);
    return (
        <input
            type="number"
            style={NUMBER_INPUT_STYLE}
            min={0}
            max={100}
            step={5}
            value={input}
            onFocus={() => editingRef.current = true}
            onChange={e => setInput(e.target.value)}
            onBlur={() => {
                editingRef.current = false;
                const parsed = parseFloat(input);
                if (Number.isFinite(parsed)) {
                    const percent = Math.max(0, Math.min(100, Math.round(parsed)));
                    onChange(percent / 100);
                    setInput(String(percent));
                } else {
                    setInput(String(Math.round(value * 100)));
                }
            }}
            onKeyDown={e => {
                if (e.key === 'Enter') {
                    e.currentTarget.blur();
                }
            }}
        />
    );
}

/**
 * the style tab of the panel: the styles, the display settings and the look and visibility of the items
 * display settings are not part of keys, they apply to every frame, they are part of a style
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 18.12.2026
 */
function StylePanelComponent(props: IStylePanelProps) {

    const { renderActive, onApply, layers, onLayersChange, styleState, onStyleStateChange, unstored, selectRequest, windAutoColor, onApplyStyle } = props;

    // the storms can only be switched where the wind was fetched with the reflectivity (see WindUtil)
    const windIndex = useWindIndex();

    return (
        <div>
        {/* display settings are not part of keys, they apply to every frame, they are part of a style */}
        <StyleSectionComponent state={styleState} onApplyStyle={onApplyStyle} openRequest={selectRequest?.count}>
            <div style={{ ...ROW_STYLE, alignItems: 'flex-start' }}>
                <span style={{ ...labelStyle, lineHeight: '22px' }} title="not stored in keys, applies to every rendered frame">display</span>
                {/* the checkboxes wrap onto a second line rather than widening the panel */}
                <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: '12px', minWidth: 0, marginLeft: CHECKBOX_INSET }}>
                    {LAYER_LABELS.filter(({ key }) => key === 'storms' ? WindUtil.hasStorms(windIndex) : true).map(({ key, label }) => (
                        <label key={key} style={{ ...ROW_STYLE, gap: '4px', cursor: 'pointer' }}>
                            <input
                                type="checkbox"
                                style={CHECKBOX_STYLE}
                                checked={layers[key]}
                                onChange={e => onLayersChange({ ...layers, [key]: e.target.checked })}
                            />
                            <span style={{ opacity: layers[key] ? 1 : 0.6 }}>{label}</span>
                        </label>
                    ))}
                </div>
            </div>
            {AMOUNT_LABELS.map(({ key, label, title }) => (
                <div key={key} style={ROW_STYLE} title={title}>
                    <span style={labelStyle}>{label}</span>
                    {key === 'wash' && (
                        <input
                            type="color"
                            style={COLOR_INPUT_STYLE}
                            title="the color the image is washed out towards: white for a bright base, i.e. parchment or a dark slate for others"
                            aria-label="wash color"
                            value={toCssColor(layers.washColor)}
                            onChange={e => onLayersChange({ ...layers, washColor: fromCssColor(e.target.value) })}
                        />
                    )}
                    <Slider
                        size="small"
                        sx={{ ...SLIDER_SX, flexGrow: 1, margin: '0 6px' }}
                        min={0}
                        max={100}
                        step={5}
                        value={Math.round(layers[key] * 100)}
                        onChange={(_e, value) => onLayersChange({ ...layers, [key]: (value as number) / 100 })}
                    />
                    <PercentField value={layers[key]} onChange={value => onLayersChange({ ...layers, [key]: value })} />
                </div>
            ))}
            {/* a separator between the display settings and the items */}
            <div style={SECTION_STYLE}>
                <StyleItemsComponent state={styleState} onChange={onStyleStateChange} windAutoColor={windAutoColor} unstored={unstored} selectRequest={selectRequest} onApply={onApply} renderActive={renderActive} />
            </div>
        </StyleSectionComponent>
        </div>
    );

}

export default StylePanelComponent;
