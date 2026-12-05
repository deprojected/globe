import { invalidate, useFrame, useThree } from '@react-three/fiber';
import { JSX, useEffect, useRef, useState } from 'react';
import { ArrowHelper, BufferGeometry, CanvasTexture, Color, FrontSide, Group, Mesh, MeshLambertMaterial, MeshPhongMaterial, MeshPhysicalMaterial, Object3D, Plane, PlaneHelper, Texture, Vector3 } from 'three';
import { Collada, ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js'
import { ISphereCapGeo } from '../utils/ISphereCapGeo';
import { GeoUtil } from '../utils/GeoUtil';
import { ObjectUtil } from '../utils/ObjectUtil';
import SphereCapComponent from './SphereCapComponent';
import { IObject3DProps } from './types/IObject3DProps';


const Object3DComponent = (props: IObject3DProps) => {

  const { url, instant, degS, offH, degLat, degLon, rotZ, color } = { ...props };

  const { scene } = useThree();

  const [object3d, setObject3d] = useState<Object3D>();
  const [lineSegments, setLineSegments] = useState<JSX.Element>();

  const groupRef = useRef<Group>(null);
  const sphereCapGeoRef = useRef<ISphereCapGeo>(undefined);

  const findRecursive = (children: any[], type: string) => {

    const meshes = [];
    for (let childIndex = 0; childIndex < children.length; childIndex++) {
      const child = children[childIndex];
      if (child.type === type) {
        meshes.push(child);
      }
      meshes.push(...findRecursive(child.children, type));

    }
    return meshes;
  };

  useEffect(() => {

    console.debug('✨ building object3d component');

    const loader = new ColladaLoader();
    loader.load(
      url,
      function (object: Collada) {

        object.scene.castShadow = true;

        const material = color ? new MeshPhysicalMaterial({
          reflectivity: 0.75,
          specularIntensity: 1,
          color: new Color(color),
          roughness: 0.50,
          metalness: 0.50,
          clearcoat: 1.00
        }) : undefined;

        const allGroups: Group[] = findRecursive(object.scene.children, 'Group');
        allGroups.forEach(mesh => {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        });

        const allMeshes: Mesh[] = findRecursive(object.scene.children, 'Mesh');
        allMeshes.forEach(mesh => {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          if (material) {
            mesh.material = material;
          }
        });

        console.log('object3d', object);
        groupRef.current.add(object.scene);
        setObject3d(object.scene);
      }
    );


    const points: Vector3[] = [];



    const _bufferGeometry = new BufferGeometry().setFromPoints(points);
    const _lineSegments: JSX.Element = <lineSegments castShadow={true} receiveShadow={true} renderOrder={2} geometry={_bufferGeometry} key={ObjectUtil.createId()} frustumCulled={false}>
      <lineBasicMaterial color={0xffffff} transparent={true} opacity={1} depthTest={true} />
    </lineSegments>
    setLineSegments(_lineSegments);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  const updateDragon = () => {

    if (object3d && sphereCapGeoRef.current) {

      const capCenter = new Vector3(0, sphereCapGeoRef.current.center, 0);
      const dragonPos = GeoUtil.degToSphereCapPos(degLon, degLat, sphereCapGeoRef.current);
      const dragonDir = dragonPos.clone().sub(capCenter);

      // console.log('dragonPos', dragonPos);
      // dragon.position.set(dragonPos.x, dragonPos.y, dragonPos.z);
      // // dragon.rotation.set(0, 0, 0);
      // dragon.lookAt(dragonPos.clone().add(dragonDir));

      const mInst = instant / (1000 * 60 * 60 * 15);

      object3d.rotation.set(0, 0, 0);
      object3d.position.set(0.00, 0.00, -0.035);
      object3d.scale.set(0.243, 0.243, 0.243);
      // dragon.rotateX(Math.PI / 2);
      object3d.rotateZ(rotZ);
      // object3d.translateZ(0.2);

      groupRef.current.position.set(capCenter.x, capCenter.y, capCenter.z);
      groupRef.current.lookAt(capCenter.clone().add(dragonDir));
      groupRef.current.translateZ(sphereCapGeoRef.current.radius);
      groupRef.current.rotateZ(2);

      // scene.add(new ArrowHelper(new Vector3(0, 1, 1), dragonPos))

      // const points: Vector3[] = [];
      // points.push(capCenter);
      // points.push(capCenter.clone().add(dragonDir));
      // const _bufferGeometry = new BufferGeometry().setFromPoints(points);
      // const _lineSegments: JSX.Element = <lineSegments renderOrder={3} geometry={_bufferGeometry} key={ObjectUtil.createId()} frustumCulled={false}>
      //   <lineBasicMaterial color={0xffffff} transparent={true} opacity={1} depthTest={true} />
      // </lineSegments>
      // setLineSegments(_lineSegments);

      invalidate();

    }

  };

  useEffect(() => {

    console.debug('⚙ updating dragon component (dragon)', object3d);

    if (object3d) {
      updateDragon();
    }


    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [object3d]);

  useEffect(() => {

    console.debug('⚙ updating object3d component (instant, degS, offH, degLat, degLon)', instant, degS, offH, degLat, degLon);

    sphereCapGeoRef.current = GeoUtil.toSphereCapGeo(degS, offH);
    updateDragon();

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instant, degS, offH, degLat, degLon]);

  useFrame(() => { // { gl, scene, camera }

    // if (dragon) {
    //   updateDragon();
    // }

  }, 1);

  return (
    <>
      <group frustumCulled={false} ref={groupRef}>

      </group>
      <group>
        {lineSegments}
      </group>
    </>
  );

};

export default Object3DComponent;
