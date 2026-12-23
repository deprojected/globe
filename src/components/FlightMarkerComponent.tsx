import { invalidate } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from "three";
import { FlightUtil } from "../utils/FlightUtil";
import { SceneSelectUtil } from "../utils/SceneSelectUtil";
import { IFlightTrack } from "./types/IFlightTrack";

export interface IFlightMarkerProps {
    flight: IFlightTrack;
    /**
     * the color of the flights' routes (see ISymbology)
     */
    color: number;
    instant: number;
    degS: number;
    offH: number;
    /**
     * share of the terrain's relief, the marker's altitude is on that scale (see FlightUtil.toAltitudeH)
     */
    reliefHeight: number;
    /**
     * edge length of the marker in scene units
     */
    size: number;
    /**
     * called on a click on it, which selects it in the content panel (see SceneSelectUtil), none while nothing can be selected
     */
    onSelect?: () => void;
}

/**
 * a flat, faceted dart, nose at +z, up at +y, about one unit long
 */
const createDartGeometry = (): BufferGeometry => {
    const N = [0, 0, 0.6]; // nose
    const L = [-0.25, 0, -0.4]; // left wing tip
    const R = [0.25, 0, -0.4]; // right wing tip
    const T = [0, 0.18, -0.25]; // top ridge
    const B = [0, -0.06, -0.25]; // bottom ridge
    const faces = [
        N, L, T, N, T, R, L, R, T, // top
        N, B, L, N, R, B, L, B, R, // bottom
    ];
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(faces.flat(), 3));
    geometry.computeVertexNormals(); // non-indexed, so normals are flat per face
    return geometry;
};

/**
 * 3d marker at the position of a flight at the current instant
 * sits at the departure position before takeoff and at the arrival position after landing
 *
 * @author deprojected
 * @since 05.12.2026
 */
function FlightMarkerComponent(props: IFlightMarkerProps) {

    const { flight, color: colorHex, instant, degS, offH, reliefHeight, size, onSelect } = props;
    const selectHandlers = useMemo(() => SceneSelectUtil.toHandlers(onSelect), [onSelect]);

    const geometry = useMemo(() => createDartGeometry(), []);
    useEffect(() => () => geometry.dispose(), [geometry]);

    // last valid heading, kept when the heading can not be derived (i.e. a track standing still)
    const forwardRef = useRef<Vector3>(new Vector3());

    const { position, quaternion } = useMemo(() => {

        // up is the surface normal, forward the direction of travel along the surface
        const { position, up, forward } = FlightUtil.toSceneFrame(flight, instant, degS, offH, reliefHeight);
        if (forward.lengthSq() > 0) {
            forwardRef.current.copy(forward);
        } else if (forwardRef.current.lengthSq() === 0) {
            forwardRef.current.copy(new Vector3(0, 1, 0).cross(up).normalize()); // any direction on the surface
        }
        const f = forwardRef.current.clone().sub(up.clone().multiplyScalar(forwardRef.current.dot(up))).normalize();
        const right = up.clone().cross(f);

        const quaternion = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, up, f));
        return { position, quaternion };

    }, [flight, instant, degS, offH, reliefHeight]);

    // the canvas renders on demand
    useEffect(() => {
        invalidate();
    }, [position, quaternion]);

    const color = useMemo(() => new Color(colorHex), [colorHex]);

    return (
        <mesh
            geometry={geometry}
            position={position}
            quaternion={quaternion}
            scale={size}
            castShadow={true}
            frustumCulled={false}
            renderOrder={4}
            {...selectHandlers}
        >
            {/* emissive, so the marker stays visible on the night side */}
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.35} flatShading={true} side={DoubleSide} />
        </mesh>
    );

}

export default FlightMarkerComponent;
