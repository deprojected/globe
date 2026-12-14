import { useEffect, useMemo, useRef } from "react";
import * as three from 'three';
import { SphereCapUtil } from "../utils/SphereCapUtil";
import { ISphereCapProps } from "./types/ISphereCapProps";

/**
 * indexed latitude / longitude grid on the sphere cap, see SphereCapUtil for the layout
 * the index and the uvs are built once, positions and normals are rewritten in place when degS or offH change
 */
function SphereCapComponent(props: ISphereCapProps) {

    const { degS, segW, segH, offH, latA, latB } = props;

    const geomRef = useRef<three.BufferGeometry>(new three.BufferGeometry());

    // the buffers are sized once, segW, segH, latA and latB are expected to stay the same for the lifetime of the component
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const grid = useMemo(() => SphereCapUtil.toGrid(segW, segH, latA, latB), []);
    const index = useMemo(() => SphereCapUtil.createIndex(grid), [grid]);
    const uvs = useMemo(() => SphereCapUtil.createUvs(grid), [grid]);
    const positions = useMemo(() => new Float32Array(grid.vertexCount * 3), [grid]);
    const normals = useMemo(() => new Float32Array(grid.vertexCount * 3), [grid]);

    useEffect(() => {

        console.debug('⚙ updating sphere cap component (degS, offH)', degS, offH);

        const start = performance.now();
        SphereCapUtil.fillPositionsAndNormals(grid, degS, offH, positions, normals);
        console.debug(`⚙ sphere cap ${grid.vertexCount} vertices in ${(performance.now() - start).toFixed(0)} ms`);

        geomRef.current.attributes.position.needsUpdate = true;
        geomRef.current.attributes.normal.needsUpdate = true;

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [degS, offH]);

    return (
        <bufferGeometry ref={geomRef} >
            <bufferAttribute attach={'index'} args={[index, 1]} />
            <bufferAttribute attach={'attributes-position'} args={[positions, 3]} />
            <bufferAttribute attach={'attributes-normal'} args={[normals, 3]} />
            <bufferAttribute attach={'attributes-uv'} args={[uvs, 2]} />
        </bufferGeometry>
    );

}

export default SphereCapComponent;
