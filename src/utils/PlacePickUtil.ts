import { RefObject } from "react";
import { Vector3 } from "three";
import { IViewApi } from "../components/types/IControlsProps";
import { IGeoJsonLayer } from "../components/types/IGeoJsonLayer";
import { IRasterData } from "../raster/IRasterData";
import { RasterUtil } from "../raster/RasterUtil";
import { AssetUtil } from "./AssetUtil";
import { GeoUtil } from "./GeoUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";
import { ILabelPick, LabelPickUtil, TLabelProjector } from "./LabelPickUtil";

/**
 * what is on the globe, read at every pick, so the handlers of the canvas can be set up once
 */
export interface IPlacePickSource {
    degSRef: RefObject<number>;
    reliefHeightRef: RefObject<number>;
    geoJsonLayersRef: RefObject<IGeoJsonLayer[]>;
}

export interface IPlacePicker {
    /**
     * the ground under the pointer, and the feature there with its name (searched top down through the layers with a label field)
     * @param named false to look for the ground only
     */
    pick: (clientX: number, clientY: number, named?: boolean) => { ground: { lon: number, lat: number } | undefined, named: ILabelPick | undefined };
    /**
     * screen positions of geographic positions on the surface at the labels' height, none on the far side of the globe (its surface facing away from the camera)
     */
    toProjector: () => TLabelProjector;
}

/**
 * finding the place under the pointer, for placing content (see usePicking) and drawing (see useDrawing)
 *
 * @author deprojected
 * @since 28.12.2026
 */
export class PlacePickUtil {

    static create(viewApi: IViewApi, { degSRef, reliefHeightRef, geoJsonLayersRef }: IPlacePickSource): IPlacePicker {

        // positions are found on the terrain, where the layers' points and lines are drawn (at sea level until the elevation is loaded)
        let rasterData: IRasterData | undefined;
        RasterUtil.getRasterData(AssetUtil.url(GroundLabelUtil.ELEVATION_PATH)).then(data => {
            rasterData = data;
        }).catch(e => console.warn('elevation for labels not loaded', e));

        const toProjector = (): TLabelProjector => {
            const baseGeo = GeoUtil.toSphereCapGeo(degSRef.current, 0);
            const sphereCapGeo = { ...baseGeo };
            const camera = new Vector3(...viewApi.getGeoCamera());
            const project = viewApi.getProjector();
            const position = new Vector3();
            const normal = new Vector3();
            const toCamera = new Vector3();
            return (lon, lat) => {
                sphereCapGeo.scale = (baseGeo.radius + GroundLabelUtil.toOffH(lon, lat, rasterData, reliefHeightRef.current)) / baseGeo.radius;
                GeoUtil.toCapPosition(lon, lat, sphereCapGeo, position);
                GeoUtil.toCapNormal(lon, lat, sphereCapGeo, normal);
                if (normal.dot(toCamera.copy(camera).sub(position)) <= 0) {
                    return undefined;
                }
                return project(position.x, position.y, position.z);
            };
        };

        const pick: IPlacePicker['pick'] = (clientX, clientY, named = true) => {
            const { origin, direction } = viewApi.getRay(clientX, clientY);
            const ground = GroundLabelUtil.intersectSurface(new Vector3(...origin), new Vector3(...direction), degSRef.current, rasterData, reliefHeightRef.current);
            return { ground, named: named ? LabelPickUtil.pick(geoJsonLayersRef.current, clientX, clientY, ground, toProjector()) : undefined };
        };

        return { pick, toProjector };

    }

}
