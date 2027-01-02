import { NotEqualStencilFunc, ReplaceStencilOp } from "three";

/**
 * transparent wide lines (Line2, LineSegments2) draw every segment as a quad with round ends, the ends of neighbouring segments overlap at the joints
 * blended twice there, a transparent line shows a dot at every joint (most visible on a bright ground, i.e. the atlas style)
 * with these material settings every pixel of a line is blended once: the first fragment writes the line's stencil value, later fragments of the same value are discarded
 * lines with different values do not hide each other, the stencil is cleared every frame (autoClear, requires stencil: true on the canvas)
 *
 * stencil values: flights 1-7, great circles 8-11, eclipses 12-15, triangles 16-19, buffers 20-23, sun paths 24-27, geojson layers 28-252, the mountains 253, the rhumb lines of the compass rose and the ships and creatures they pass behind 254, the rubberband 255
 *
 * @author deprojected
 * @since 13.12.2026
 */
export class LineStencilUtil {

    /**
     * the lines to the mouse while a great circle, a triangle or a buffer is placed (see RubberbandComponent)
     */
    static readonly RUBBERBAND_REF = 255;

    /**
     * shared with the ships and creatures, which are drawn first, so the lines pass behind them (see CreatureComponent)
     */
    static readonly RHUMB_REF = 254;

    /**
     * where the signs of the mountains overlap, the one drawn first stays (see MountainComponent)
     */
    static readonly MOUNTAIN_REF = 253;

    static flightRef(index: number): number {
        return 1 + index % 7;
    }

    static circleRef(index: number): number {
        return 8 + index % 4;
    }

    static eclipseRef(index: number): number {
        return 12 + index % 4;
    }

    static triangleRef(index: number): number {
        return 16 + index % 4;
    }

    static bufferRef(index: number): number {
        return 20 + index % 4;
    }

    static sunPathRef(index: number): number {
        return 24 + index % 4;
    }

    static geoJsonRef(index: number): number {
        return 28 + index % 225;
    }

    /**
     * the material settings for a line with the given stencil value, to spread onto a drei Line (or its material)
     */
    static toProps(stencilRef: number) {
        return {
            stencilWrite: true,
            stencilFunc: NotEqualStencilFunc,
            stencilZPass: ReplaceStencilOp,
            stencilRef,
        };
    }

}
