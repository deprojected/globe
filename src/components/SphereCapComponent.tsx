import { useEffect, useMemo, useRef } from "react";
import * as three from 'three';
import { GeoUtil } from "../utils/GeoUtil";
import { ISphereCapProps } from "./types/ISphereCapProps";


function SphereCapComponent(props: ISphereCapProps) {

    const { degS, segW, segH, offH, latA, latB } = props;

    const geomRef = useRef<three.BufferGeometry>(new three.BufferGeometry());

    const vertexCount = segW * segH * 6;

    const posCurr = useMemo(() => new Float32Array(vertexCount * 3), []);
    const nrmCurr = useMemo(() => new Float32Array(vertexCount * 3), []);
    const uv_Curr = useMemo(() => new Float32Array(vertexCount * 2), []);

    const recalculateAttributes = () => {

        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH);

        const degLatIncr = 180 / segH; // number of segments along meridian
        const degLonIncr = 360 / segW;

        const positions: three.Vector3[] = [];
        const normals: three.Vector3[] = [];
        const uvs: number[] = [];

        const toV = (degLat: number): number => {
            return 1 - (180 - (degLat + 90)) / 180;
        };
        const toU = (degLon: number): number => {
            return degLon / 360;
        };


        let degLatA = latA;
        for (let degLatB = latA - degLatIncr; degLatB >= latB; degLatB -= degLatIncr) {

            // console.log('degLat', degLatA, degLatB, toDegLatS(degLatA), toDegLatS(degLatB));
            // console.log('degLat', degLatB, toV(degLatB));

            let degLonA = 0;
            for (let degLonB = degLonIncr; degLonB <= 360; degLonB += degLonIncr) {

                // console.log('degLon', degLonA, degLonB);
                // console.log('degLon', degLonB, toU(degLonB));

                // first triangle
                positions.push(GeoUtil.degToSphereCapPos(degLonB, degLatA, sphereCapGeo));
                positions.push(GeoUtil.degToSphereCapPos(degLonA, degLatA, sphereCapGeo));
                positions.push(GeoUtil.degToSphereCapPos(degLonB, degLatB, sphereCapGeo));
                normals.push(GeoUtil.degToSphereCapNrm(degLonB, degLatA, sphereCapGeo));
                normals.push(GeoUtil.degToSphereCapNrm(degLonA, degLatA, sphereCapGeo));
                normals.push(GeoUtil.degToSphereCapNrm(degLonB, degLatB, sphereCapGeo));
                uvs.push(toU(degLonB), toV(degLatA));
                uvs.push(toU(degLonA), toV(degLatA));
                uvs.push(toU(degLonB), toV(degLatB));

                // second triangle
                positions.push(GeoUtil.degToSphereCapPos(degLonB, degLatB, sphereCapGeo));
                positions.push(GeoUtil.degToSphereCapPos(degLonA, degLatA, sphereCapGeo));
                positions.push(GeoUtil.degToSphereCapPos(degLonA, degLatB, sphereCapGeo));
                normals.push(GeoUtil.degToSphereCapNrm(degLonB, degLatB, sphereCapGeo));
                normals.push(GeoUtil.degToSphereCapNrm(degLonA, degLatA, sphereCapGeo));
                normals.push(GeoUtil.degToSphereCapNrm(degLonA, degLatB, sphereCapGeo));
                uvs.push(toU(degLonB), toV(degLatB));
                uvs.push(toU(degLonA), toV(degLatA));
                uvs.push(toU(degLonA), toV(degLatB));

                degLonA = degLonB;

            }

            degLatA = degLatB;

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

export default SphereCapComponent;