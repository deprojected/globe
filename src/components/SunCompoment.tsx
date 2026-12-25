import { invalidate, useFrame, useThree } from '@react-three/fiber';
import { JSX, useEffect, useMemo, useRef, useState } from 'react';
import { BufferGeometry, Color, DirectionalLight, DoubleSide, MeshPhysicalMaterial, Object3D, PointLight, PointLightHelper, Sprite, Vector3 } from 'three';
import { DeviceUtil } from '../utils/DeviceUtil';
import { GeoUtil } from '../utils/GeoUtil';
import { ISunProps } from './types/ISunProps';
import { MoonPhaseUtil } from '../utils/MoonPhaseUtil';
import { useCaptureSize } from '../utils/useCaptureSize';


/**
 * intensity of the sun light (point light with decay 0 and directional light give the same irradiance at the same intensity)
 */
/**
 * the sun's sprite, the sun yellow of its daily path (see AxisComponent)
 */
const SUN_COLOR = '#ffd36b';
/**
 * opacity of the fill inside the sun's outline
 */
const SUN_FILL_ALPHA = 0.5;
const SUN_INTENSITY = 5.0;

const spriteWorld = new Vector3();

/**
 * sun distances (from the globe center) between which the point light fades out and the directional light fades in
 * the sun moves away as degS grows (about 4 at degS 137, about 1700 at degS 179.9), from far away the point light's cube shadow map covers the globe with only a few texels
 * a directional light with an orthographic shadow box fitted to the globe keeps full resolution and needs one shadow pass instead of six
 * the rays of a near point light spread out, the directional light's are parallel, so the surface is lit at different angles: a hard switch shows as a jump in brightness, the crossfade hides it
 */
const DIRECTIONAL_MIN_SUN_DISTANCE = 4;
const DIRECTIONAL_FULL_SUN_DISTANCE = 16;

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
 * side of the directional light's shadow map, smaller on phones and tablets to save memory (130 MB at 4096, a quarter at 2048)
 */
const DIRECTIONAL_SHADOW_SIZE = 4096;
const DIRECTIONAL_SHADOW_SIZE_TOUCH = 2048;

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

  const { instant, degS, shadowCasters, rotating, lit = true } = { ...props };

  const captureSize = useCaptureSize();

  const geomRefA = useRef<BufferGeometry>(new BufferGeometry());
  const materialRefA = useRef<MeshPhysicalMaterial>(new MeshPhysicalMaterial());
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the setter is used by the commented out line segments
  const [lineSegments, setLineSegments] = useState<JSX.Element>();

  const vertexCount = 360 * 3 / 1;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const posCurr = useMemo(() => new Float32Array(vertexCount * 3), []);

  const lightRef = useRef<PointLight>(new PointLight());
  const dirLightRef = useRef<DirectionalLight>(new DirectionalLight());
  // the directional light points at the globe center
  const dirTargetRef = useRef<Object3D>(new Object3D());
  const helperRef = useRef<PointLightHelper>(undefined);
  const spriteRefS = useRef<Sprite>(null);
  // a yellow outline with a light fill, as large as the moon (see MoonComponent)
  const colorMapS = useMemo(() => {
    const texture = MoonPhaseUtil.createSpriteTexture();
    MoonPhaseUtil.drawSpriteTexture(texture, context => {
      context.fillStyle = SUN_COLOR;
      context.strokeStyle = SUN_COLOR;
      context.beginPath();
      context.arc(0, 0, MoonPhaseUtil.SPRITE_RADIUS, 0, Math.PI * 2);
      context.globalAlpha = SUN_FILL_ALPHA;
      context.fill();
      context.globalAlpha = 1;
      context.stroke();
    });
    return texture;
  }, []);
  useEffect(() => () => colorMapS.dispose(), [colorMapS]);

  // a minimum size on screen, so the sun stays readable when zoomed out, as the moon (see MoonPhaseUtil.toSpriteScale)
  useFrame(({ camera }) => {
    const sprite = spriteRefS.current;
    if (sprite) {
      sprite.scale.setScalar(MoonPhaseUtil.toSpriteScale(sprite.getWorldPosition(spriteWorld), camera, captureSize));
    }
  });

  const { gl, scene } = useThree();

  const configureLight = (light: PointLight, textureFraction: number) => {

    // light.position.set(0, 1, 1);
    // light.lookAt(0, 0, 0);
    light.intensity = SUN_INTENSITY; //props.intensity;
    // light.angle = 150 * Math.PI / 180; // 65
    // light.penumbra = 0.10; // 0.33;
    light.decay = 0.0;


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
    // one map for the whole globe, about 2.1 / 4096 = 0.0005 world units per texel (twice that on touch devices)
    const mapSize = DeviceUtil.toTextureSize(DIRECTIONAL_SHADOW_SIZE, DIRECTIONAL_SHADOW_SIZE_TOUCH, gl.capabilities.maxTextureSize);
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

      const gCenterA = new Vector3(xSum, ySum, zSum);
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

    scene.add(dirTargetRef.current);

    helperRef.current = new PointLightHelper(lightRef.current);
    // scene.add(helperRef.current); 

    // scene.add(new CameraHelper(lightRef.current.shadow.camera));

    // arrowRef.current = new ArrowHelper(new Vector3(0, 0, 0), new Vector3(0, 1, 0), 0.25, 0xffff00, 0.25);
    // scene.add(arrowRef.current);

    recalculateFaces();
    invalidate();

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {

    console.debug('⚙ updating sun component (instant, degS)', instant, degS);

    // the same sun position as everywhere else, finite near degS 180 (see GeoUtil.DEG_S_SUN_MAX), the shadow bound below still uses the actual degS
    const sunPosL = GeoUtil.toSunFePosition(instant, degS);

    spriteRefS.current?.position.set(sunPosL.x, sunPosL.y, sunPosL.z);

    lightRef.current.position.set(sunPosL.x, sunPosL.y, sunPosL.z);

    // the light by sun distance: point light while the sun is near (flat cap), directional light when it is far (near sphere), crossfaded in between
    // each light casts shadows while it lights the globe, its shadow only takes away its own share of the light
    // the number of shadow casting lights changes at both ends of the crossfade, which recompiles the materials once each time degS crosses one
    const sunDistance = sunPosL.length();
    const t = Math.max(0, Math.min(1, (sunDistance - DIRECTIONAL_MIN_SUN_DISTANCE) / (DIRECTIONAL_FULL_SUN_DISTANCE - DIRECTIONAL_MIN_SUN_DISTANCE)));
    const directionalShare = t * t * (3 - 2 * t);
    const boundRadius = toGlobeBoundRadius(degS);

    const pointLight = lightRef.current;
    pointLight.intensity = lit ? SUN_INTENSITY * (1 - directionalShare) : 0;
    pointLight.castShadow = lit && directionalShare < 1;
    // fit the shadow range to the globe, so no part of it falls outside the shadow camera (it previously ended at 3)
    pointLight.shadow.camera.near = Math.max(0.01, sunDistance - boundRadius);
    pointLight.shadow.camera.far = sunDistance + boundRadius;
    pointLight.shadow.camera.updateProjectionMatrix();

    const dirLight = dirLightRef.current;
    dirLight.intensity = lit ? SUN_INTENSITY * directionalShare : 0;
    dirLight.castShadow = lit && directionalShare > 0;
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

    console.debug(`☀ sun light (directional share ${directionalShare.toFixed(2)}, distance ${sunDistance.toFixed(2)}, bound ${boundRadius.toFixed(3)})`);

    // render the shadow map once with the new sun position (shadow.autoUpdate is off)
    pointLight.shadow.needsUpdate = true;
    dirLight.shadow.needsUpdate = true;

    recalculateFaces();
    invalidate();

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instant, degS, colorMapS, lit]);

  /**
   * objects casting shadows were added or removed, or the rotation was switched, render the shadow maps once without moving the sun
   * effects run after the commit, so removed objects are already detached from the scene
   */
  useEffect(() => {
    lightRef.current.shadow.needsUpdate = true;
    dirLightRef.current.shadow.needsUpdate = true;
    invalidate();
  }, [shadowCasters, rotating]);

  return <>
    <pointLight ref={lightRef} />
    <directionalLight ref={dirLightRef} />
    {
      <sprite
        renderOrder={MoonPhaseUtil.SPRITE_RENDER_ORDER}
        ref={spriteRefS}
        scale={[MoonPhaseUtil.SPRITE_SCALE, MoonPhaseUtil.SPRITE_SCALE, MoonPhaseUtil.SPRITE_SCALE]}
      >
        <spriteMaterial
          visible={true}
          transparent={true}
          depthWrite={false}
          opacity={1}
          map={colorMapS}
        />
      </sprite >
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
