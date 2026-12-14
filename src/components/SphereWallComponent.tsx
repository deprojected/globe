import { useEffect, useMemo, useRef } from "react";
import * as three from 'three';
import { GeoUtil } from "../utils/GeoUtil";
import { ISphereCapProps } from "./types/ISphereCapProps";


function SphereWallComponent(props: ISphereCapProps) {

    const { degS, segW, segH, offH } = props;

    const geomRef = useRef<three.BufferGeometry>(new three.BufferGeometry());

    const vertexCount = segW * segH * 6; // actually too many vertices

    // eslint-disable-next-line react-hooks/exhaustive-deps
    const posCurr = useMemo(() => new Float32Array(vertexCount * 3), []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const nrmCurr = useMemo(() => new Float32Array(vertexCount * 3), []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const uv_Curr = useMemo(() => new Float32Array(vertexCount * 2), []);

    const useZIdxs = useRef<number[]>([]);
    const useZVals = useRef<number[]>([]);

    const recalculateAttributes = () => {

        const sphereCapGeoU = GeoUtil.toSphereCapGeo(degS, offH);
        const sphereCapGeoL = GeoUtil.toSphereCapGeo(degS, offH - 0.05);

        const degLonIncr = 360 / segW;

        const positions: three.Vector3[] = [];
        const normals: three.Vector3[] = [];
        const uvs: number[] = [];

        const degLatA = -90;
        // const degLatB = 180;

        // console.log('degLat', degLatA, degLatB, toDegLatS(degLatA), toDegLatS(degLatB));
        // console.log('degLat', degLatB, toV(degLatB));

        let degLonA = 0;
        for (let degLonB = degLonIncr; degLonB <= 360; degLonB += degLonIncr) {

            // console.log('degLon', degLonA, degLonB);
            // console.log('degLon', degLonB, toU(degLonB));

            // const sphereCapGeoL = sphereCapGeoD; // useZ ? GeoUtil.toSphereCapGeo(degS, offH - 0.05 - (Math.random() * 0.3)) : sphereCapGeoD;

            // first triangle
            positions.push(GeoUtil.degToSphereCapPos(degLonB, degLatA, sphereCapGeoU));
            positions.push(GeoUtil.degToSphereCapPos(degLonA, degLatA, sphereCapGeoU));
            positions.push(GeoUtil.degToSphereCapPos(degLonB - degLonIncr / 2, degLatA, sphereCapGeoL));

            normals.push(GeoUtil.degToSphereWallNrm(degLonB, degLatA, sphereCapGeoU));
            normals.push(GeoUtil.degToSphereWallNrm(degLonA, degLatA, sphereCapGeoU));
            normals.push(GeoUtil.degToSphereWallNrm(degLonB, degLatA, sphereCapGeoL));
            // uvs.push(toU(degLonB), toV(degLatA));
            // uvs.push(toU(degLonA), toV(degLatA));
            // uvs.push(toU(degLonB), toV(degLatB));

            // second triangle , useZ ? sphereCapGeoZ : sphereCapGeoL
            const useZIdx = -1; // useZIdxs.current.indexOf(degLonB)
            if (useZIdx >= 0) {

                const sphereCapGeoZ = GeoUtil.toSphereCapGeo(degS, offH - 0.05 - useZVals.current[useZIdx]);

                positions.push(GeoUtil.degToSphereCapPos(degLonB - degLonIncr / 2, degLatA, sphereCapGeoL));
                positions.push(GeoUtil.degToSphereCapPos(degLonA, degLatA, sphereCapGeoU));
                positions.push(GeoUtil.degToSphereCapPos(degLonA, degLatA, sphereCapGeoZ));

                positions.push(GeoUtil.degToSphereCapPos(degLonA - degLonIncr / 2, degLatA, sphereCapGeoL));
                positions.push(GeoUtil.degToSphereCapPos(degLonA, degLatA, sphereCapGeoZ));
                positions.push(GeoUtil.degToSphereCapPos(degLonA, degLatA, sphereCapGeoU));

                normals.push(GeoUtil.degToSphereWallNrm(degLonB, degLatA, sphereCapGeoL));
                normals.push(GeoUtil.degToSphereWallNrm(degLonA, degLatA, sphereCapGeoU));
                normals.push(GeoUtil.degToSphereWallNrm(degLonA, degLatA, sphereCapGeoL));

                normals.push(GeoUtil.degToSphereWallNrm(degLonB, degLatA, sphereCapGeoL));
                normals.push(GeoUtil.degToSphereWallNrm(degLonA, degLatA, sphereCapGeoU));
                normals.push(GeoUtil.degToSphereWallNrm(degLonA, degLatA, sphereCapGeoL));

            } else {

                positions.push(GeoUtil.degToSphereCapPos(degLonB - degLonIncr / 2, degLatA, sphereCapGeoL));
                positions.push(GeoUtil.degToSphereCapPos(degLonA, degLatA, sphereCapGeoU));
                positions.push(GeoUtil.degToSphereCapPos(degLonA - degLonIncr / 2, degLatA, sphereCapGeoL));
                normals.push(GeoUtil.degToSphereWallNrm(degLonB, degLatA, sphereCapGeoL));
                normals.push(GeoUtil.degToSphereWallNrm(degLonA, degLatA, sphereCapGeoU));
                normals.push(GeoUtil.degToSphereWallNrm(degLonA, degLatA, sphereCapGeoL));

            }

            // uvs.push(toU(degLonB), toV(degLatB));
            // uvs.push(toU(degLonA), toV(degLatA));
            // uvs.push(toU(degLonA), toV(degLatB));

            degLonA = degLonB;

        }

        for (let i = 0; i < positions.length; i++) {
            posCurr[i * 3 + 0] = positions[i].x;
            posCurr[i * 3 + 1] = positions[i].y;
            posCurr[i * 3 + 2] = positions[i].z;
        }
        for (let i = 0; i < normals.length; i++) {
            nrmCurr[i * 3 + 0] = normals[i].x;
            nrmCurr[i * 3 + 1] = normals[i].y;
            nrmCurr[i * 3 + 2] = normals[i].z;
        }
        for (let i = 0; i < uvs.length; i++) {
            uv_Curr[i] = uvs[i];
        }

        geomRef.current.attributes.position.needsUpdate = true;
        geomRef.current.attributes.normal.needsUpdate = true;
        geomRef.current.attributes.uv.needsUpdate = true;


    };

    useEffect(() => {

        console.debug('✨ building radcalc component', props);

        const degLonIncr = 360 / segW;
        for (let degLonB = degLonIncr; degLonB <= 360; degLonB += degLonIncr) {

            // console.log('degLon', degLonA, degLonB);
            // console.log('degLon', degLonB, toU(degLonB));

            if (Math.random() < 0.20) { // 0.15
                useZIdxs.current.push(degLonB);
                useZVals.current.push(Math.random() * 0.03);
            }

        }

        recalculateAttributes();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {

        console.debug('⚙ updating globe component (degS, offH)', degS, offH);

        recalculateAttributes();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [degS, offH]);

    return (
        <bufferGeometry ref={geomRef} >
            <bufferAttribute attach={'attributes-position'} count={vertexCount}
                array={posCurr} args={[posCurr, 3]}
                itemSize={3}
            />
            <bufferAttribute attach={'attributes-normal'} count={vertexCount}
                array={nrmCurr} args={[nrmCurr, 3]}
                itemSize={3}
            />
            <bufferAttribute attach={'attributes-uv'} count={vertexCount}
                array={uv_Curr} args={[uv_Curr, 2]}
                itemSize={2}
            />
        </bufferGeometry>
    );

}

export default SphereWallComponent;