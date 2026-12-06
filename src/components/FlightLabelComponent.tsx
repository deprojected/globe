import { invalidate, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, Color, Group, LinearFilter, PerspectiveCamera, SRGBColorSpace, Vector3 } from "three";
import { FlightUtil } from "../utils/FlightUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { FONT_FAMILY } from "../utils/FontUtil";
import { ScreenshotUtil } from "../utils/ScreenshotUtil";
import { IFlightLabel, IFlightTrack } from "./types/IFlightTrack";

export interface IFlightLabelProps {
    flight: IFlightTrack;
    /**
     * the flight's label settings with defaults applied (FlightUtil.labelOf)
     */
    label: IFlightLabel;
    degS: number;
    offH: number;
}

/**
 * layout in output pixels (ScreenshotUtil.OUTPUT_DIM_Y high), the same unit as the frame info
 */
const FONT_SIZE = 18;
const LINE_WIDTH = 1.5;
/**
 * space between the end of the leader line and the text
 */
const GAP = 4;
/**
 * room around the text for its shadow
 */
const PADDING = 4;
/**
 * the text texture is drawn at this multiple of output pixels, so it stays sharp on high density screens and when zoomed
 */
const SUPERSAMPLE = 3;

/**
 * the label text drawn onto a canvas, sized in output pixels
 * same look as the frame info: light text with a soft shadow, readable on the day and the night side
 */
const createTextTexture = (text: string): { texture: CanvasTexture, width: number, height: number } => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    const font = `${FONT_SIZE * SUPERSAMPLE}px ${FONT_FAMILY}`;
    context.font = font;
    const width = Math.ceil(context.measureText(text).width / SUPERSAMPLE) + PADDING * 2;
    const height = Math.ceil(FONT_SIZE * 1.3) + PADDING * 2;
    canvas.width = width * SUPERSAMPLE;
    canvas.height = height * SUPERSAMPLE;
    // resizing the canvas resets the context
    context.font = font;
    context.textBaseline = 'middle';
    context.fillStyle = 'rgb(230, 230, 230)';
    context.shadowColor = 'rgba(0, 0, 0, 0.8)';
    context.shadowBlur = 4 * SUPERSAMPLE;
    context.globalAlpha = 0.9;
    context.fillText(text, PADDING * SUPERSAMPLE, canvas.height / 2);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    return { texture, width, height };
};

const clampUnit = (value: number) => Math.max(-1, Math.min(1, value));

/**
 * label of a flight (flight number and departure date), attached to the route by a leader line
 * faces the camera and keeps its size on screen, the text stays level while the leader line points in the chosen direction
 * hidden while its anchor is on the far side of the globe
 *
 * @author deprojected
 * @since 06.12.2026
 */
function FlightLabelComponent(props: IFlightLabelProps) {

    const { flight, label, degS, offH } = props;
    const { visible, position: percent, angle, length } = label;

    const groupRef = useRef<Group>(null);

    // the anchor on the route, at the given percentage of its length
    const anchorInstant = useMemo(() => FlightUtil.instantAtDistance(flight, percent / 100), [flight.coordinates, flight.times, percent]);
    const { anchor, up } = useMemo(() => {
        const sample = FlightUtil.sample(flight, anchorInstant);
        return {
            anchor: FlightUtil.toScenePosition(sample, degS, offH),
            up: GeoUtil.degToSphereCapNrm(sample.lon - 180, sample.lat, GeoUtil.toSphereCapGeo(degS, offH)).normalize(),
        };
    }, [flight.coordinates, flight.times, anchorInstant, degS, offH]);

    const text = FlightUtil.toLabelText(flight);
    const textImage = useMemo(() => createTextTexture(text), [text]);
    useEffect(() => () => textImage.texture.dispose(), [textImage]);

    const color = useMemo(() => new Color(flight.color), [flight.color]);

    // leader line from the anchor (origin) in the chosen direction, the text box beyond its end
    // the box moves smoothly around the end of the line: to the right of it at 0°, above it at 90°, centered between
    const radians = angle * GeoUtil.GRAD_TO_RAD;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const endX = cos * length;
    const endY = sin * length;
    const boxX = endX + clampUnit(cos / Math.SQRT1_2) * textImage.width / 2 + cos * GAP;
    const boxY = endY + clampUnit(sin / Math.SQRT1_2) * textImage.height / 2 + sin * GAP;

    // the canvas renders on demand
    useEffect(() => {
        invalidate();
    }, [visible, anchor, angle, length, textImage, color]);

    // face the camera and scale so one unit is one output pixel at the anchor's depth
    const toCamera = useMemo(() => new Vector3(), []);
    const viewDirection = useMemo(() => new Vector3(), []);
    useFrame(({ camera }) => {
        const group = groupRef.current;
        if (!group) {
            return;
        }
        toCamera.copy(camera.position).sub(anchor);
        const depth = -toCamera.dot(camera.getWorldDirection(viewDirection));
        group.visible = visible && depth > 0 && toCamera.dot(up) > 0;
        if (!group.visible) {
            return;
        }
        const perspective = camera as PerspectiveCamera;
        const viewHeight = 2 * depth * Math.tan(perspective.fov * GeoUtil.GRAD_TO_RAD / 2) / (perspective.zoom || 1);
        group.position.copy(anchor);
        group.quaternion.copy(camera.quaternion);
        group.scale.setScalar(viewHeight / ScreenshotUtil.OUTPUT_DIM_Y);
    });

    return (
        <group ref={groupRef} frustumCulled={false}>
            {length > 0 ? (
                <mesh position={[endX / 2, endY / 2, 0]} rotation={[0, 0, radians]} renderOrder={10} frustumCulled={false}>
                    <planeGeometry args={[length, LINE_WIDTH]} />
                    <meshBasicMaterial color={color} transparent={true} opacity={0.9} depthTest={false} depthWrite={false} toneMapped={false} />
                </mesh>
            ) : null}
            <mesh position={[boxX, boxY, 0]} renderOrder={10} frustumCulled={false}>
                <planeGeometry args={[textImage.width, textImage.height]} />
                <meshBasicMaterial map={textImage.texture} transparent={true} depthTest={false} depthWrite={false} toneMapped={false} />
            </mesh>
        </group>
    );

}

export default FlightLabelComponent;
