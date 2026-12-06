import { invalidate, useThree } from '@react-three/fiber';
import { JSX, useEffect, useMemo, useRef, useState } from 'react';
import SunCalc from 'suncalc';
import { BackSide, BufferGeometry, Color, DirectionalLight, DoubleSide, FrontSide, Matrix3, MeshPhysicalMaterial, Object3D, Plane, PlaneHelper, PointLight, PointLightHelper, SpotLight, SpotLightHelper, Sprite, SRGBColorSpace, Texture, TextureLoader, Vector3 } from 'three';
import { GeoUtil } from '../utils/GeoUtil';
import { ISunProps } from './types/ISunProps';
import { ObjectUtil } from '../utils/ObjectUtil';
import { AssetUtil } from '../utils/AssetUtil';


/**
 * intensity of the sun light (point light with decay 0 and directional light give the same irradiance at the same intensity)
 */
const SUN_INTENSITY = 5.0;

/**
 * sun distance (from the globe center) above which the directional light is used instead of the point light
 * the sun moves away as degS grows (about 4 at degS 140, about 1700 at degS 179.9), from far away the point light's cube shadow map covers the globe with only a few texels
 * a directional light with an orthographic shadow box fitted to the globe keeps full resolution and needs one shadow pass instead of six
 */
const DIRECTIONAL_MIN_SUN_DISTANCE = 4;

/**
 * height above the sphere cap that the shadow cameras must still enclose (terrain and clouds)
 */
const SHADOW_BOUND_OFF_H = 0.035;

/**
 * shadow biases, in normalized shadow depth, the world distance is bias * (far - near) (about 2.5 for both lights, since both ranges are fitted to the globe)
 * kept well below the height of high mountains (about 0.0155 above sea level), otherwise their shadows disappear
 */
const POINT_SHADOW_BIAS = -0.0004;
const DIRECTIONAL_SHADOW_BIAS = -0.0002;

/**
 * radius around the origin that encloses the whole sphere cap (including terrain and clouds) for the given degS
 * the cap is rotationally symmetric around the y axis, so one meridian is enough
 */
const toGlobeBoundRadius = (degS: number): number => {
  const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, SHADOW_BOUND_OFF_H);
  let boundRadius = 0;
  for (let degLat = -90; degLat <= 90; degLat += 1) {
    boundRadius = Math.max(boundRadius, GeoUtil.degToSphereCapPos(0, degLat, sphereCapGeo).length());
  }
  return boundRadius * 1.02;
}

const SunCompoment = (props: ISunProps) => {

  const { instant, degS, shadowCasters } = { ...props };

  const geomRefA = useRef<BufferGeometry>(new BufferGeometry());
  const materialRefA = useRef<MeshPhysicalMaterial>(new MeshPhysicalMaterial());
  const [lineSegments, setLineSegments] = useState<JSX.Element>();

  const vertexCount = 360 * 3 / 1;
  const posCurr = useMemo(() => new Float32Array(vertexCount * 3), []);

  const lightRef = useRef<PointLight>(new PointLight());
  const dirLightRef = useRef<DirectionalLight>(new DirectionalLight());
  // the directional light points at the globe center
  const dirTargetRef = useRef<Object3D>(new Object3D());
  const helperRef = useRef<PointLightHelper>(undefined);
  const targetRef = useRef<Object3D>(new Object3D());
  const spriteRefS = useRef<Sprite>(null);
  const spriteRefM = useRef<Sprite>(null);
  const [colorMapS, setColorMapS] = useState<Texture>();
  const [colorMapM, setColorMapM] = useState<Texture>();

  const { gl, scene } = useThree();

  const configureLight = (light: PointLight, textureFraction: number) => {

    // light.position.set(0, 1, 1);
    // light.lookAt(0, 0, 0);
    light.intensity = SUN_INTENSITY; //props.intensity;
    // light.angle = 150 * Math.PI / 180; // 65
    // light.penumbra = 0.10; // 0.33;
    light.decay = 0.0;

    // light.target = targetRef.current;

    light.castShadow = true;
    // the shadow only changes when the sun moves (instant, degS), not when the camera moves
    // the point light renders 6 cube faces of the full terrain per update, so it is updated on demand only (see the instant / degS effect)
    light.shadow.autoUpdate = false;
    light.shadow.needsUpdate = true;
    // light.shadow.camera.top = 100;
    // light.shadow.camera.bottom = -100;
    // light.shadow.camera.left = -100;
    // light.shadow.camera.right = 100;
    // near / far are fitted to the globe whenever the sun moves (see the instant / degS effect)
    light.shadow.camera.near = 0.1;
    light.shadow.camera.far = 3;
    // light.shadow.camera.lookAt(0, 0, 0);
    light.shadow.bias = POINT_SHADOW_BIAS;

    const maxTextureSize = gl.capabilities.maxTextureSize;
    light.shadow.mapSize.width = maxTextureSize / textureFraction;
    light.shadow.mapSize.height = maxTextureSize / textureFraction;

  };

  const configureDirectionalLight = (light: DirectionalLight) => {

    light.intensity = 0; // switched on in the instant / degS effect, when the sun is far away
    light.castShadow = false;
    light.target = dirTargetRef.current;
    // like the point light, the shadow map is only updated when the sun moves
    light.shadow.autoUpdate = false;
    light.shadow.needsUpdate = true;
    light.shadow.bias = DIRECTIONAL_SHADOW_BIAS;
    // one map for the whole globe, about 2.1 / 4096 = 0.0005 world units per texel
    const mapSize = Math.min(4096, gl.capabilities.maxTextureSize);
    light.shadow.mapSize.width = mapSize;
    light.shadow.mapSize.height = mapSize;

  };

  const recalculateFaces = () => {

    const pointsT0: Vector3[] = GeoUtil.getTerminatorPoints(instant, degS, 0).points;

    let xSum = 0;
    let ySum = 0;
    let zSum = 0;

    if (spriteRefS.current?.position) {

      for (let i = 0; i < pointsT0.length - 1; i += 2) {
        xSum += pointsT0[i].x;
        ySum += pointsT0[i].y;
        zSum += pointsT0[i].z;
      }
      xSum /= pointsT0.length * 0.5;
      ySum /= pointsT0.length * 0.5;
      zSum /= pointsT0.length * 0.5;

      let gCenterA = new Vector3(xSum, ySum, zSum);
      const gDirA = gCenterA.clone().sub(spriteRefS.current?.position).multiplyScalar(-0.75);
      const gCenterB = gCenterA.clone().add(gDirA);

      const positions: Vector3[] = [];
      for (let i = 0; i < pointsT0.length - 1; i += 2) {

        positions.push(gCenterB);
        positions.push(pointsT0[i]);
        positions.push(pointsT0[i + 1]);

      }

      for (let i = 0; i < positions.length; i++) {
        posCurr[i * 3 + 0] = positions[i].x;
        posCurr[i * 3 + 1] = positions[i].y;
        posCurr[i * 3 + 2] = positions[i].z;
      }
      geomRefA.current.attributes.position.needsUpdate = true;

      geomRefA.current.computeVertexNormals();
      materialRefA.current.needsUpdate = true;

      // const points: Vector3[] = [];
      // points.push(gCenterA);
      // points.push(gCenterB);

      // const _bufferGeometry = new BufferGeometry().setFromPoints(points);
      // const _lineSegments: JSX.Element = <lineSegments renderOrder={3} geometry={_bufferGeometry} key={ObjectUtil.createId()} frustumCulled={false}>
      //   <lineBasicMaterial color={0xffff77} transparent={false} opacity={1} depthTest={true} />
      // </lineSegments>
      // setLineSegments(_lineSegments);

      invalidate();

    }

  }

  useEffect(() => {

    console.debug('✨ building sun component');

    configureLight(lightRef.current, 8);
    configureDirectionalLight(dirLightRef.current);
    // lightRef.current.rotateZ(10 * GeoUtil.GRAD_TO_RAD)

    scene.add(targetRef.current);
    scene.add(dirTargetRef.current);

    helperRef.current = new PointLightHelper(lightRef.current);
    // scene.add(helperRef.current); 

    // scene.add(new CameraHelper(lightRef.current.shadow.camera));

    // arrowRef.current = new ArrowHelper(new Vector3(0, 0, 0), new Vector3(0, 1, 0), 0.25, 0xffff00, 0.25);
    // scene.add(arrowRef.current);

    new TextureLoader().load(
      AssetUtil.url('images/sun.png'),
      (t) => {
        t.colorSpace = SRGBColorSpace;
        setColorMapS(t)
      }
    );
    new TextureLoader().load(
      AssetUtil.url('images/moon.png'),
      (t) => {
        t.colorSpace = SRGBColorSpace;
        setColorMapM(t)
      }
    );

    recalculateFaces();
    invalidate();

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * https://stackoverflow.com/questions/32597503/finding-the-intersection-point-of-a-bundle-of-planes-3-in-three-js
   * @param p1
   * @param p2
   * @param p3
   * @returns
   */
  const vertIntersectPlanes = (p1: Plane, p2: Plane, p3: Plane) => {

    let n1 = p1.normal, n2 = p2.normal, n3 = p3.normal;

    let x1 = p1.coplanarPoint(new Vector3());
    let x2 = p2.coplanarPoint(new Vector3());
    let x3 = p3.coplanarPoint(new Vector3());

    let f1 = new Vector3().crossVectors(n2, n3).multiplyScalar(x1.dot(n1));
    let f2 = new Vector3().crossVectors(n3, n1).multiplyScalar(x2.dot(n2));
    let f3 = new Vector3().crossVectors(n1, n2).multiplyScalar(x3.dot(n3));

    let det = new Matrix3().set(n1.x, n1.y, n1.z, n2.x, n2.y, n2.z, n3.x, n3.y, n3.z).determinant();
    let vectorSum = new Vector3().add(f1).add(f2).add(f3);
    let planeIntersection = new Vector3(vectorSum.x / det, vectorSum.y / det, vectorSum.z / det);

    return planeIntersection;

  }

  useEffect(() => {

    console.debug('⚙ updating sun component (instant, degS)', instant, degS);

    const position = SunCalc.getPosition(new Date(instant), GeoUtil.LATITUDE, GeoUtil.LONGITUDE);

    // finite sun position near degS 180 (see GeoUtil.DEG_S_SUN_MAX), the shadow bound below still uses the actual degS
    const sphereCapGeo = GeoUtil.toSphereCapGeo(GeoUtil.toSunDegS(degS));
    // const capCenter = new Vector3(0, sphereCapGeo.center, 0);

    const sunVirtualPosition000 = GeoUtil.toSunVirtualPositions(instant, position.altitude * GeoUtil.RAD_TO_GRAD, 0, sphereCapGeo);
    const sunVirtualPositionP30 = GeoUtil.toSunVirtualPositions(instant, 30 + position.altitude * GeoUtil.RAD_TO_GRAD, 0, sphereCapGeo);
    const sunVirtualPositionM30 = GeoUtil.toSunVirtualPositions(instant, -30 + position.altitude * GeoUtil.RAD_TO_GRAD, 0, sphereCapGeo);

    const planeP30 = new Plane().setFromCoplanarPoints(sunVirtualPositionP30.surface, sunVirtualPositionP30.virtual, sunVirtualPositionP30.surface.clone().add(sunVirtualPositionP30.normalLat));
    const planeM30 = new Plane().setFromCoplanarPoints(sunVirtualPositionM30.surface, sunVirtualPositionM30.virtual, sunVirtualPositionM30.surface.clone().add(sunVirtualPositionM30.normalLat));
    const planeN00 = new Plane(sunVirtualPositionP30.normalLat, 0);

    // scene.add(new PlaneHelper(planeP30));
    // scene.add(new PlaneHelper(planeM30));
    // scene.add(new PlaneHelper(planeN00));

    const sunPosL = vertIntersectPlanes(planeP30, planeM30, planeN00);
    // sunPosL.y = 0.1; // manual override of sun height, 0.1 is low, 0.01 is very low
    const sunDir = sunVirtualPosition000.surface.clone().sub(sunVirtualPosition000.virtual).normalize();
    if (degS < 0) {
      sunDir.multiplyScalar(-1);
    }
    const sunPosT = sunPosL.clone().add(sunDir);
    // console.log('sunPosL', sunPosL)
    // sunPosL = sunPosL.clone().multiplyScalar(2);

    // console.log('sunVirtualPosition000.surface', sunVirtualPosition000.surface);

    // sunPosL = sunVirtualPosition000.surface.clone();

    // console.log('sunVirtualPosition000', sunVirtualPosition000.virtual);

    // arrowRef.current.position.set(sunPosL.x, sunPosL.y, sunPosL.z);
    // arrowRef.current.setDirection(sunDir);

    // console.log('spriteRef.current', spriteRefS.current);
    spriteRefS.current?.position.set(sunPosL.x, sunPosL.y, sunPosL.z);
    spriteRefM.current?.position.set(-sunPosL.x, sunPosL.y, -sunPosL.z);

    lightRef.current.position.set(sunPosL.x, sunPosL.y, sunPosL.z);
    targetRef.current.position.set(sunPosT.x, sunPosT.y, sunPosT.z);
    // targetRef.current.position.set(0, 0, 0);

    // pick the light by sun distance: point light while the sun is near (flat cap), directional light when it is far (near sphere)
    // switching changes the number of shadow casting lights, which recompiles the materials once, that only happens when degS crosses the threshold
    const sunDistance = sunPosL.length();
    const useDirectional = sunDistance > DIRECTIONAL_MIN_SUN_DISTANCE;
    const boundRadius = toGlobeBoundRadius(degS);

    const pointLight = lightRef.current;
    pointLight.intensity = useDirectional ? 0 : SUN_INTENSITY;
    pointLight.castShadow = !useDirectional;
    // fit the shadow range to the globe, so no part of it falls outside the shadow camera (it previously ended at 3)
    pointLight.shadow.camera.near = Math.max(0.01, sunDistance - boundRadius);
    pointLight.shadow.camera.far = sunDistance + boundRadius;
    pointLight.shadow.camera.updateProjectionMatrix();

    const dirLight = dirLightRef.current;
    dirLight.intensity = useDirectional ? SUN_INTENSITY : 0;
    dirLight.castShadow = useDirectional;
    // light placed just outside the globe in the sun's direction, the orthographic shadow box encloses the globe
    const dirLightDistance = boundRadius + 0.5;
    const dirLightPos = sunPosL.clone().normalize().multiplyScalar(dirLightDistance);
    dirLight.position.copy(dirLightPos);
    dirTargetRef.current.position.set(0, 0, 0);
    dirTargetRef.current.updateMatrixWorld();
    const dirShadowCamera = dirLight.shadow.camera;
    dirShadowCamera.left = -boundRadius;
    dirShadowCamera.right = boundRadius;
    dirShadowCamera.top = boundRadius;
    dirShadowCamera.bottom = -boundRadius;
    dirShadowCamera.near = dirLightDistance - boundRadius - 0.1;
    dirShadowCamera.far = dirLightDistance + boundRadius + 0.1;
    dirShadowCamera.updateProjectionMatrix();

    console.debug(`☀ sun light (${useDirectional ? 'directional' : 'point'}, distance ${sunDistance.toFixed(2)}, bound ${boundRadius.toFixed(3)})`);

    // render the shadow map once with the new sun position (shadow.autoUpdate is off)
    pointLight.shadow.needsUpdate = true;
    dirLight.shadow.needsUpdate = true;

    recalculateFaces();
    invalidate();

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instant, degS, colorMapS, colorMapM]);

  /**
   * objects casting shadows were added or removed, render the shadow maps once without moving the sun
   * effects run after the commit, so removed objects are already detached from the scene
   */
  useEffect(() => {
    lightRef.current.shadow.needsUpdate = true;
    dirLightRef.current.shadow.needsUpdate = true;
    invalidate();
  }, [shadowCasters]);

  return <>
    <pointLight ref={lightRef} />
    <directionalLight ref={dirLightRef} />
    {
      colorMapS ? <sprite
        renderOrder={5}
        ref={spriteRefS}
        scale={[0.15, 0.15, 0.15]}
      >
        <spriteMaterial
          visible={true}
          transparent={true}
          opacity={1}
          map={colorMapS}
        />
      </sprite > : null
    }
    {
      colorMapM ? <sprite
        renderOrder={5}
        ref={spriteRefM}
        scale={[0.05, 0.05, 0.05]}
      >
        <spriteMaterial
          visible={true}
          transparent={true}
          opacity={1}
          map={colorMapM}
        />
      </sprite > : null
    }
    <mesh position={[0, 0, 0]} renderOrder={2} castShadow={true} receiveShadow={true} frustumCulled={false}>
      <bufferGeometry ref={geomRefA} >
        <bufferAttribute attach={'attributes-position'} count={vertexCount}
          array={posCurr} args={[posCurr, 3]}
          itemSize={3}

        />
      </bufferGeometry>
      <meshPhysicalMaterial
        ref={materialRefA}
        visible={false}
        transparent={true}
        opacity={0}
        side={DoubleSide}
        color={new Color(0xffffff)}
        specularIntensity={0.50} // 0.50
        roughness={0.55}
        reflectivity={0.50} // 0.75
        wireframe={false}
        depthTest={true}
        depthWrite={false}
      />
    </mesh>
    {lineSegments}

  </>;

};

export default SunCompoment;
