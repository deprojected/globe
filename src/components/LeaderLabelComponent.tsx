import { invalidate, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, Color, Group, LinearFilter, Mesh, PerspectiveCamera, Quaternion, SRGBColorSpace, Vector3 } from "three";
import { GeoUtil } from "../utils/GeoUtil";
import { HUD_FONT_FAMILY, useHudFont } from "../utils/FontUtil";
import { HUD_ALPHA, HUD_COLOR, applyHudShadow } from "../utils/HudStyle";
import { ScreenshotUtil } from "../utils/ScreenshotUtil";

export interface ILeaderLabelProps {
    /**
     * scene position the leader line starts at, and the surface normal there (the label hides while the normal faces away from the camera)
     */
    anchor: Vector3;
    up: Vector3;
    text: string;
    /**
     * color of the leader line (and the dot)
     */
    color: number;
    visible: boolean;
    /**
     * length of the leader line in output pixels, seen from the side (it points away from the surface, so it gets shorter when seen from above)
     */
    length: number;
    /**
     * mark the anchor with a dot (i.e. a place on the ground, where there is no route to attach to)
     */
    dot?: boolean;
}

/**
 * layout in output pixels (ScreenshotUtil.OUTPUT_DIM_Y high), the same unit as the frame info
 */
const FONT_SIZE = 17;
const LINE_WIDTH = 1.5;
const DOT_RADIUS = 3;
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
 * how far the line must lean sideways on screen (sine of its angle from vertical) for the text to be fully left or right aligned to its end
 * a line within about 12° of vertical blends from centered text (straight up, i.e. on the flat map) to aligned text (leaning, i.e. towards the edge of the globe)
 */
const ALIGN_RANGE_X = 0.2;

/**
 * the label text drawn onto a canvas, sized in output pixels
 * same look and font as the frame info: light text with a soft shadow, readable on the day and the night side
 */
const createTextTexture = (text: string): { texture: CanvasTexture, width: number, height: number } => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    const font = `${FONT_SIZE * SUPERSAMPLE}px ${HUD_FONT_FAMILY}`;
    context.font = font;
    const width = Math.ceil(context.measureText(text).width / SUPERSAMPLE) + PADDING * 2;
    const height = Math.ceil(FONT_SIZE * 1.3) + PADDING * 2;
    canvas.width = width * SUPERSAMPLE;
    canvas.height = height * SUPERSAMPLE;
    // resizing the canvas resets the context
    context.font = font;
    context.textBaseline = 'middle';
    context.fillStyle = HUD_COLOR;
    applyHudShadow(context, 4 * SUPERSAMPLE);
    context.globalAlpha = HUD_ALPHA;
    context.fillText(text, PADDING * SUPERSAMPLE, canvas.height / 2);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    return { texture, width, height };
};

const clampUnit = (value: number) => Math.max(-1, Math.min(1, value));

/**
 * text attached to a point in the scene by a leader line, used for flight labels and labels on the ground
 * the leader line points away from the surface (along its normal), the text sits beyond its end, faces the camera and keeps its size on screen
 * the line keeps its length in output pixels at any zoom, seen from above it gets shorter, until the text sits over the anchor
 * hidden while its anchor is on the far side of the globe
 *
 * @author deprojected
 * @since 06.12.2026
 */
function LeaderLabelComponent(props: ILeaderLabelProps) {

    const { anchor, up, text, visible, length, dot = false } = props;

    const groupRef = useRef<Group>(null);
    const lineRef = useRef<Mesh>(null);
    const boxRef = useRef<Mesh>(null);

    // canvas text does not wait for the font, the texture is drawn again once it is there
    const fontLoaded = useHudFont();
    const textImage = useMemo(() => createTextTexture(text), [text, fontLoaded]);
    useEffect(() => () => textImage.texture.dispose(), [textImage]);

    const color = useMemo(() => new Color(props.color), [props.color]);

    // the canvas renders on demand
    useEffect(() => {
        invalidate();
    }, [visible, anchor, up, length, textImage, color, dot]);

    const toCamera = useMemo(() => new Vector3(), []);
    const viewDirection = useMemo(() => new Vector3(), []);
    const upOnScreen = useMemo(() => new Vector3(), []);
    const inverseCamera = useMemo(() => new Quaternion(), []);
    const cameraPosition = useMemo(() => new Vector3(), []);
    const cameraRotation = useMemo(() => new Quaternion(), []);
    const parentRotation = useMemo(() => new Quaternion(), []);

    // every frame: face the camera, scale so one unit is one output pixel at the anchor's depth, and lay out line and text
    useFrame(({ camera }) => {
        const group = groupRef.current;
        const line = lineRef.current;
        const box = boxRef.current;
        if (!group || !line || !box) {
            return;
        }
        // anchor and up are given in the frame of the parent (the tilted geographic frame of the scene), so is the camera here
        const parent = group.parent;
        cameraPosition.copy(camera.position);
        cameraRotation.copy(camera.quaternion);
        if (parent) {
            parent.updateWorldMatrix(true, false);
            parent.worldToLocal(cameraPosition);
            cameraRotation.premultiply(parent.getWorldQuaternion(parentRotation).invert());
        }
        toCamera.copy(cameraPosition).sub(anchor);
        const depth = -toCamera.dot(viewDirection.set(0, 0, -1).applyQuaternion(cameraRotation));
        group.visible = visible && depth > 0 && toCamera.dot(up) > 0;
        if (!group.visible) {
            return;
        }
        const perspective = camera as PerspectiveCamera;
        const viewHeight = 2 * depth * Math.tan(perspective.fov * GeoUtil.GRAD_TO_RAD / 2) / (perspective.zoom || 1);
        group.position.copy(anchor);
        group.quaternion.copy(cameraRotation);
        group.scale.setScalar(viewHeight / ScreenshotUtil.OUTPUT_DIM_Y);

        // the surface normal as seen on screen: x right, y up, its length shrinks to 0 when looking straight down on the anchor
        upOnScreen.copy(up).applyQuaternion(inverseCamera.copy(cameraRotation).invert());
        const dirX = upOnScreen.x;
        const dirY = upOnScreen.y;
        const endX = dirX * length;
        const endY = dirY * length;
        const lineLength = Math.hypot(endX, endY);

        line.visible = lineLength > 0.5;
        line.position.set(endX / 2, endY / 2, 0);
        line.rotation.set(0, 0, Math.atan2(endY, endX));
        line.scale.set(Math.max(lineLength, 1e-6), 1, 1);

        // the text beyond the end of the line: above it when the line points up, to its side when it points sideways, over the anchor when seen from above
        box.position.set(
            endX + clampUnit(dirX / ALIGN_RANGE_X) * textImage.width / 2 + dirX * GAP,
            endY + clampUnit(dirY / Math.SQRT1_2) * textImage.height / 2 + dirY * GAP,
            0,
        );
    });

    return (
        <group ref={groupRef} frustumCulled={false}>
            {dot ? (
                <mesh renderOrder={10} frustumCulled={false}>
                    <circleGeometry args={[DOT_RADIUS, 16]} />
                    <meshBasicMaterial color={color} transparent={true} opacity={0.9} depthTest={false} depthWrite={false} toneMapped={false} />
                </mesh>
            ) : null}
            {/* unit length, scaled to the line's length on screen every frame */}
            <mesh ref={lineRef} renderOrder={10} frustumCulled={false}>
                <planeGeometry args={[1, LINE_WIDTH]} />
                <meshBasicMaterial color={color} transparent={true} opacity={0.9} depthTest={false} depthWrite={false} toneMapped={false} />
            </mesh>
            <mesh ref={boxRef} renderOrder={10} frustumCulled={false}>
                <planeGeometry args={[textImage.width, textImage.height]} />
                <meshBasicMaterial map={textImage.texture} transparent={true} depthTest={false} depthWrite={false} toneMapped={false} />
            </mesh>
        </group>
    );

}

export default LeaderLabelComponent;
