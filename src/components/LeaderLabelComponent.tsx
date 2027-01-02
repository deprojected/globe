import { invalidate, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, Color, Group, LinearFilter, Mesh, MeshBasicMaterial, PerspectiveCamera, Quaternion, RepeatWrapping, SRGBColorSpace, Vector3 } from "three";
import { GeoUtil } from "../utils/GeoUtil";
import { toFontFamily, toFontPrefix, useTextFonts } from "../utils/FontUtil";
import { SceneSelectUtil } from "../utils/SceneSelectUtil";
import { ILeaderSymbol, ITextSymbol } from "./types/ILabelSymbol";
import { CaptureFrameUtil } from '../utils/CaptureFrameUtil';
import { useCaptureSize } from '../utils/useCaptureSize';

export interface ILeaderLabelProps {
    /**
     * scene position the leader line starts at, and the surface normal there (the label hides while the normal faces away from the camera), none for a centered text that is not on the surface, it always shows
     */
    anchor: Vector3;
    up?: Vector3;
    /**
     * several lines where it holds line breaks
     */
    text: string;
    /**
     * optional text after the text, drawn smaller on the same baseline (i.e. the ground speed of a flight)
     */
    suffix?: string;
    /**
     * how the text is drawn, resolved (see LabelSymbolUtil.resolve)
     */
    textSymbol: ITextSymbol;
    /**
     * how the leader line and the dot at the anchor are drawn, resolved, with the owner's color if it takes it
     */
    leaderSymbol: ILeaderSymbol;
    visible: boolean;
    /**
     * length of the leader line in output pixels, seen from the side (it points away from the surface, so it gets shorter when seen from above)
     */
    length: number;
    /**
     * called on a click on the text or the dot, which selects it in the content panel (see SceneSelectUtil), none while it can not be selected
     */
    onSelect?: () => void;
    /**
     * the text centered on the anchor, without leader line and dot
     */
    centered?: boolean;
    /**
     * a scene position the centered text must not cover: it fades out as it gets too close to it on screen, i.e. zoomed far out
     */
    clearOf?: Vector3;
    /**
     * the centered text not over the anchor, but beyond it as seen from clearOf, with the same gap on screen whatever the distance of the two (i.e. the number of an angle beyond its arc)
     */
    beyond?: boolean;
    /**
     * false for a centered text that stays however close it gets to clearOf, i.e. the name of a place, true by default
     */
    fadeClose?: boolean;
    /**
     * 0..1, over the opacities of the symbols, for changes from frame to frame, as the text is not drawn anew for it, 1 by default
     */
    opacity?: number;
    /**
     * how far below the horizon of its anchor the label still shows (sine of the angle), for an anchor high above the ground, which is seen from beyond the horizon of the ground
     */
    horizonDip?: number;
}

/**
 * gap in output pixels between the anchor and a text beyond it
 */
const BEYOND_GAP = 10;

/**
 * how far a centered text must be from the position it must not cover (see clearOf), in widths of the text: hidden up to the first, fully shown from the second on
 */
const CLEAR_HIDDEN = 0.88;
const CLEAR_SHOWN = 0.98;
/**
 * the same for a text beyond its anchor, by the distance of the anchor
 */
const BEYOND_HIDDEN = 0.33;
const BEYOND_SHOWN = 0.43;

/**
 * layout units (the frame's shorter side is CaptureFrameUtil.LAYOUT_SIDE), the same as the frame info
 * space between the end of the leader line and the text
 */
const GAP = 4;
/**
 * room around the text, at least, it grows with the halo
 */
const PADDING = 4;
/**
 * dashes of a dashed leader line, in output pixels
 */
const DASH = 6;
const DASH_GAP = 4;
/**
 * the text texture is drawn at this multiple of output pixels, so it stays sharp on high density screens and when zoomed
 */
const SUPERSAMPLE = 3;
/**
 * how far the line must lean sideways on screen (sine of its angle from vertical, negative to the left) for the text to be fully left or right aligned to its end
 * the text is to the right of an upright line (i.e. on the flat map, or a centered flight followed in a video, so it keeps clear of the route below), it moves to the left only once the line leans left by about 6° to 17°
 */
const ALIGN_LEFT_X = -0.3;
const ALIGN_RIGHT_X = -0.1;
/**
 * how far the line of sight must rise above the ground at the anchor (sine of the angle between them) for the label to be fully opaque
 * within about 12° of the horizon the label fades out, like the alignment above blends, instead of switching off where it goes over the horizon
 */
const FADE_RANGE = 0.2;
/**
 * size of a label whose ground is seen edge on, relative to one whose ground faces the camera
 * labels get smaller as their ground turns away: towards the horizon of the globe and further away in a tilted view (not strictly by distance, the leader line and text keep a readable size)
 */
const SIZE_MIN = 0.55;
/**
 * height of the digits relative to the font size
 */
const TEXT_HEIGHT = 0.75;
/**
 * size of the suffix relative to the text
 */
const SUFFIX_SCALE = 0.75;

const toRgba = (color: number, alpha: number) => `rgba(${(color >> 16) & 0xff}, ${(color >> 8) & 0xff}, ${color & 0xff}, ${alpha})`;

/**
 * the label text drawn onto a canvas, sized in output pixels, with an optional smaller suffix on the same baseline
 * by default the look and font of the frame info: light text with a soft dark halo, readable on the day and the night side
 * the halo is the text's shadow, drawn on its own (the text far outside the canvas, its shadow moved back in), so its opacity does not depend on the text's
 */
const createTextTexture = (text: string, suffix: string | undefined, symbol: ITextSymbol): { texture: CanvasTexture, width: number, height: number, textWidth: number, textHeight: number } => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    const family = toFontFamily(symbol.font);
    const prefix = toFontPrefix(symbol.fontStyle);
    const font = `${prefix}${symbol.size * SUPERSAMPLE}px ${family}`;
    const suffixFont = `${prefix}${symbol.size * SUFFIX_SCALE * SUPERSAMPLE}px ${family}`;
    const padding = Math.max(PADDING, Math.ceil(symbol.haloWidth * 1.5));
    const lines = text.split('\n');
    // the last line, with a space of its size before the suffix
    const lead = suffix ? `${lines[lines.length - 1]} ` : lines[lines.length - 1];
    const lineHeight = symbol.size * 1.3;
    const measure = () => {
        context.font = font;
        const metrics = context.measureText(lead);
        const above = Math.max(0, ...lines.slice(0, -1).map(line => context.measureText(line).width));
        context.font = suffixFont;
        const suffixWidth = suffix ? context.measureText(suffix).width : 0;
        return { leadWidth: metrics.width, above, suffixWidth, ascent: metrics.fontBoundingBoxAscent, descent: metrics.fontBoundingBoxDescent };
    };
    const { leadWidth, above, suffixWidth } = measure();
    const textWidth = Math.max(above, leadWidth + suffixWidth);
    const width = Math.ceil(textWidth / SUPERSAMPLE) + padding * 2;
    const height = Math.ceil(lineHeight * lines.length) + padding * 2;
    canvas.width = width * SUPERSAMPLE;
    canvas.height = height * SUPERSAMPLE;
    // resizing the canvas resets the context, the text's font box is centered vertically (like a middle baseline), the suffix shares its baseline
    const { ascent, descent } = measure();
    context.textBaseline = 'alphabetic';
    const x = padding * SUPERSAMPLE;
    const y = canvas.height / 2 + lineHeight * SUPERSAMPLE * (lines.length - 1) / 2 + ((ascent || symbol.size * SUPERSAMPLE * 0.8) - (descent || symbol.size * SUPERSAMPLE * 0.2)) / 2;
    const fill = (offsetX: number) => {
        context.font = font;
        lines.slice(0, -1).forEach((line, i) => context.fillText(line, x + offsetX, y - lineHeight * SUPERSAMPLE * (lines.length - 1 - i)));
        context.fillText(lead, x + offsetX, y);
        if (suffix) {
            context.font = suffixFont;
            context.fillText(suffix, x + leadWidth + offsetX, y);
        }
    };
    if (symbol.haloWidth > 0 && symbol.haloOpacity > 0) {
        const offset = canvas.width + canvas.height;
        context.shadowColor = toRgba(symbol.haloColor, symbol.haloOpacity);
        context.shadowBlur = symbol.haloWidth * SUPERSAMPLE;
        context.shadowOffsetX = offset;
        context.fillStyle = '#000000';
        fill(-offset);
        context.shadowColor = 'transparent';
        context.shadowBlur = 0;
        context.shadowOffsetX = 0;
    }
    context.fillStyle = toRgba(symbol.color, symbol.opacity);
    fill(0);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    return { texture, width, height, textWidth: textWidth / SUPERSAMPLE, textHeight: symbol.size * TEXT_HEIGHT + lineHeight * (lines.length - 1) };
};

/**
 * one dash and its gap, white, repeated along a dashed leader line
 */
const createDashTexture = (): CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = (DASH + DASH_GAP) * SUPERSAMPLE;
    canvas.height = 1;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, DASH * SUPERSAMPLE, 1);
    const texture = new CanvasTexture(canvas);
    texture.wrapS = RepeatWrapping;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    return texture;
};

/**
 * how far to move a text of the given half size in the direction x, y, from the arc of the radius around clearOf outward, so that its closest point (a corner or an edge, without the room for the halo) is BEYOND_GAP away from the arc
 */
const toBeyondReach = (x: number, y: number, radius: number, halfWidth: number, halfHeight: number): number => {
    let lo = 0;
    let hi = BEYOND_GAP + halfWidth + halfHeight;
    for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        const closest = Math.hypot(Math.max(0, Math.abs(x) * (radius + mid) - halfWidth), Math.max(0, Math.abs(y) * (radius + mid) - halfHeight));
        if (closest < radius + BEYOND_GAP) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    return hi;
};

const clampUnit = (value: number) => Math.max(-1, Math.min(1, value));

/**
 * text attached to a point in the scene by a leader line, used for flight labels and labels on the ground
 * the leader line points away from the surface (along its normal), the text sits beyond its end, faces the camera and keeps its size on screen at any zoom
 * the line keeps its length in output pixels at any zoom, seen from above it gets shorter, until the text sits over the anchor
 * the whole label gets smaller as its ground turns away from the camera (see SIZE_MIN), and fades out towards the horizon (see FADE_RANGE), hidden beyond it
 * a centered label has no leader line, its text lies over the anchor (i.e. the angles of a triangle)
 *
 * @author deprojected
 * @since 06.12.2026
 */
function LeaderLabelComponent(props: ILeaderLabelProps) {

    const captureSize = useCaptureSize();
    const { anchor, up, text, suffix, textSymbol, leaderSymbol, visible, length, onSelect, centered = false, clearOf, beyond = false, fadeClose = true, opacity = 1, horizonDip = 0 } = props;
    const selectHandlers = useMemo(() => SceneSelectUtil.toHandlers(onSelect), [onSelect]);

    const groupRef = useRef<Group>(null);
    const lineRef = useRef<Mesh>(null);
    const lineMaterialRef = useRef<MeshBasicMaterial>(null);
    const dotMaterialRef = useRef<MeshBasicMaterial>(null);
    const boxRef = useRef<Mesh>(null);
    const boxMaterialRef = useRef<MeshBasicMaterial>(null);

    // canvas text does not wait for the font, the texture is drawn again once it is there
    const { font, fontStyle, color: textColor, opacity: textOpacity, size, haloColor, haloOpacity, haloWidth } = textSymbol;
    const fontLoaded = useTextFonts([font]);
    const textImage = useMemo(
        () => createTextTexture(text, suffix, { type: 'text', font, fontStyle, color: textColor, opacity: textOpacity, size, haloColor, haloOpacity, haloWidth }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [text, suffix, fontLoaded, font, fontStyle, textColor, textOpacity, size, haloColor, haloOpacity, haloWidth],
    );
    useEffect(() => () => textImage.texture.dispose(), [textImage]);

    const { width: lineWidth, dashed, dotSize, opacity: leaderOpacity } = leaderSymbol;
    const color = useMemo(() => new Color(leaderSymbol.color), [leaderSymbol.color]);
    const dashTexture = useMemo(() => dashed ? createDashTexture() : null, [dashed]);
    useEffect(() => () => dashTexture?.dispose(), [dashTexture]);

    // the canvas renders on demand
    useEffect(() => {
        invalidate();
    }, [visible, anchor, up, length, centered, clearOf, beyond, opacity, horizonDip, textImage, color, lineWidth, dashTexture, dotSize, leaderOpacity]);

    const toCamera = useMemo(() => new Vector3(), []);
    const viewDirection = useMemo(() => new Vector3(), []);
    const upOnScreen = useMemo(() => new Vector3(), []);
    const offset = useMemo(() => new Vector3(), []);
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
        // sine of the angle the line of sight rises above the ground at the anchor, 0 at the horizon, 1 looking straight down
        const facing = up ? toCamera.dot(up) / Math.max(toCamera.length(), 1e-9) : 1;
        group.visible = visible && depth > 0 && facing > -horizonDip;
        if (!group.visible) {
            return;
        }
        const sizeScale = SIZE_MIN + (1 - SIZE_MIN) * Math.sqrt((facing + horizonDip) / (1 + horizonDip));
        const perspective = camera as PerspectiveCamera;
        const viewHeight = 2 * depth * Math.tan(perspective.fov * GeoUtil.GRAD_TO_RAD / 2) / (perspective.zoom || 1);
        // layout units over the frame's shorter side
        const unitsPerPixel = viewHeight * CaptureFrameUtil.toFrameShare(perspective.aspect, captureSize) / CaptureFrameUtil.LAYOUT_SIDE * sizeScale;
        let fade = opacity * Math.min(1, (facing + horizonDip) / FADE_RANGE);
        if (clearOf) {
            // across the view only, as seen on screen (both are about as far away)
            offset.copy(anchor).sub(clearOf).applyQuaternion(inverseCamera.copy(cameraRotation).invert());
            const distance = Math.hypot(offset.x, offset.y) / unitsPerPixel / textImage.width;
            const [hidden, shown] = beyond ? [BEYOND_HIDDEN, BEYOND_SHOWN] : [CLEAR_HIDDEN, CLEAR_SHOWN];
            fade *= fadeClose ? Math.max(0, Math.min(1, (distance - hidden) / (shown - hidden))) : 1;
            if (fade === 0) {
                group.visible = false;
                return;
            }
        }
        if (lineMaterialRef.current) {
            lineMaterialRef.current.opacity = leaderOpacity * fade;
        }
        if (dotMaterialRef.current) {
            dotMaterialRef.current.opacity = leaderOpacity * fade;
        }
        if (boxMaterialRef.current) {
            boxMaterialRef.current.opacity = fade;
        }
        group.position.copy(anchor);
        group.quaternion.copy(cameraRotation);
        group.scale.setScalar(unitsPerPixel);
        if (centered || !up) {
            line.visible = false;
            box.position.set(0, 0, 0);
            if (beyond && clearOf) {
                offset.z = 0;
                const radius = offset.length() / unitsPerPixel;
                offset.normalize();
                const reach = toBeyondReach(offset.x, offset.y, radius, textImage.textWidth / 2, textImage.textHeight / 2);
                box.position.set(offset.x * reach, offset.y * reach, 0);
            }
            return;
        }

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
        line.scale.set(Math.max(lineLength, 1e-6), lineWidth, 1);
        // the dashes keep their length, starting at the anchor
        const map = lineMaterialRef.current?.map;
        if (map) {
            map.repeat.set(lineLength / (DASH + DASH_GAP), 1);
        }

        // the text beyond the end of the line: above it and to the right when the line points up, to its side when it points sideways, to the right of the anchor when seen from above
        box.position.set(
            endX + clampUnit(((dirX - ALIGN_LEFT_X) / (ALIGN_RIGHT_X - ALIGN_LEFT_X)) * 2 - 1) * textImage.width / 2 + dirX * GAP,
            endY + clampUnit(dirY / Math.SQRT1_2) * textImage.height / 2 + dirY * GAP,
            0,
        );
    });

    return (
        <group ref={groupRef} frustumCulled={false}>
            {dotSize > 0 && !centered ? (
                <mesh renderOrder={10} frustumCulled={false} {...selectHandlers}>
                    <circleGeometry args={[dotSize / 2, 24]} />
                    <meshBasicMaterial ref={dotMaterialRef} color={color} transparent={true} opacity={leaderOpacity} depthTest={false} depthWrite={false} toneMapped={false} />
                </mesh>
            ) : null}
            {/* unit length and width, scaled to the line's length on screen and its width every frame */}
            <mesh ref={lineRef} renderOrder={10} frustumCulled={false}>
                <planeGeometry args={[1, 1]} />
                <meshBasicMaterial key={dashTexture ? 'dashed' : 'solid'} ref={lineMaterialRef} map={dashTexture} color={color} transparent={true} opacity={leaderOpacity} depthTest={false} depthWrite={false} toneMapped={false} />
            </mesh>
            <mesh ref={boxRef} renderOrder={10} frustumCulled={false} {...selectHandlers}>
                <planeGeometry args={[textImage.width, textImage.height]} />
                <meshBasicMaterial ref={boxMaterialRef} map={textImage.texture} transparent={true} depthTest={false} depthWrite={false} toneMapped={false} />
            </mesh>
        </group>
    );

}

export default LeaderLabelComponent;
