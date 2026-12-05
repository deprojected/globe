import { useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { BufferAttribute, BufferGeometry } from 'three';
import { SatRec } from 'satellite.js';
import { SatelliteUtil } from '../utils/SatelliteUtil';
import { IStarlinkProps } from './types/IStarlinkProps';
import { NotificationUtil } from "../utils/NotificationUtil";
import { AssetUtil } from "../utils/AssetUtil";

/**
 * functional react component rendering starlink satellite positions as a single point cloud
 * data is loaded from a local file, created with "npm run fetch:starlink"
 *
 * @author deprojected
 * @since 03.12.2026
 */
function StarlinkComponent(props: IStarlinkProps) {

    const { instant, degS, url = AssetUtil.url('data/starlink.json'), heightScale = 1, color = 0xffffff, size = 2, opacity = 0.25, trailMinutes = 0, trailSteps = 8 } = props;
    const trailOpacity = props.trailOpacity ?? opacity;
    const shadowOpacity = props.shadowOpacity ?? 0.15;
    const { invalidate } = useThree();

    const [satRecs, setSatRecs] = useState<SatRec[]>([]);
    const geometryRef = useRef<BufferGeometry>(new BufferGeometry());
    const trailGeometryRef = useRef<BufferGeometry>(new BufferGeometry());

    useEffect(() => {

        console.debug('✨ building starlink component', url);

        let cancelled = false;
        SatelliteUtil.loadSatRecs(url).then(_satRecs => {
            if (!cancelled) {
                console.debug(`🛰 loaded ${_satRecs.length} satellites`);
                setSatRecs(_satRecs);
            }
        }).catch(e => NotificationUtil.error(`could not load satellites: ${NotificationUtil.toMessage(e)}`, e));
        return () => {
            cancelled = true;
        };

    }, [url]);

    useEffect(() => {

        if (satRecs.length === 0) {
            return;
        }

        const geometry = geometryRef.current;
        let positionAttribute = geometry.getAttribute('position') as BufferAttribute;
        let colorAttribute = geometry.getAttribute('color') as BufferAttribute;
        if (!positionAttribute || positionAttribute.count < satRecs.length) {
            positionAttribute = new BufferAttribute(new Float32Array(satRecs.length * 3), 3);
            colorAttribute = new BufferAttribute(new Float32Array(satRecs.length * 4), 4); // rgba, alpha dimmed in earth's shadow
            geometry.setAttribute('position', positionAttribute);
            geometry.setAttribute('color', colorAttribute);
        }

        const count = SatelliteUtil.propagatePositions(satRecs, instant, degS, heightScale, shadowOpacity, positionAttribute.array as Float32Array, colorAttribute.array as Float32Array);
        positionAttribute.needsUpdate = true;
        colorAttribute.needsUpdate = true;
        geometry.setDrawRange(0, count);

        invalidate();

    }, [satRecs, instant, degS, heightScale, shadowOpacity, invalidate]);

    useEffect(() => {

        if (satRecs.length === 0 || trailMinutes <= 0 || trailSteps < 1) {
            return;
        }

        const t0 = performance.now();

        const geometry = trailGeometryRef.current;
        const vertexCount = satRecs.length * trailSteps * 2;
        let positionAttribute = geometry.getAttribute('position') as BufferAttribute;
        let colorAttribute = geometry.getAttribute('color') as BufferAttribute;
        if (!positionAttribute || positionAttribute.count !== vertexCount) {
            positionAttribute = new BufferAttribute(new Float32Array(vertexCount * 3), 3);
            colorAttribute = new BufferAttribute(new Float32Array(vertexCount * 4), 4); // rgba, alpha fades along the trail
            geometry.setAttribute('position', positionAttribute);
            geometry.setAttribute('color', colorAttribute);
        }

        SatelliteUtil.propagateTrails(satRecs, instant, degS, heightScale, shadowOpacity, trailMinutes, trailSteps, positionAttribute.array as Float32Array, colorAttribute.array as Float32Array);
        positionAttribute.needsUpdate = true;
        colorAttribute.needsUpdate = true;

        console.debug(`🛰 trails for ${satRecs.length} satellites (${trailSteps} steps) in ${Math.round(performance.now() - t0)}ms`);

        invalidate();

    }, [satRecs, instant, degS, heightScale, shadowOpacity, trailMinutes, trailSteps, invalidate]);

    useEffect(() => {
        const geometry = geometryRef.current;
        const trailGeometry = trailGeometryRef.current;
        return () => {
            geometry.dispose();
            trailGeometry.dispose();
        };
    }, []);

    return (
        <>
            {
                trailMinutes > 0 ? <lineSegments
                    geometry={trailGeometryRef.current}
                    frustumCulled={false}
                    renderOrder={2}
                >
                    <lineBasicMaterial
                        color={color}
                        vertexColors={true}
                        transparent={true}
                        opacity={trailOpacity}
                        depthTest={true}
                        depthWrite={false}
                    />
                </lineSegments> : null
            }
            <points
                geometry={geometryRef.current}
                frustumCulled={false}
                renderOrder={2}
            >
                <pointsMaterial
                    color={color}
                    vertexColors={true}
                    size={size}
                    sizeAttenuation={false}
                    transparent={true}
                    opacity={opacity}
                    depthTest={true}
                />
            </points>
        </>
    );

}

export default StarlinkComponent;
