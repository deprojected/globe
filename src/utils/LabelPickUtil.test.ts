import { IGeoJsonLayer, IGeoJsonLayerFeature, TGeoJsonLayerGeometry } from '../components/types/IGeoJsonLayer';
import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';
import { LabelPickUtil, TLabelProjector } from './LabelPickUtil';

/**
 * a flat view: 1° is 10 px, north up, the half east of lon 150 can not be seen
 */
const project: TLabelProjector = (lon, lat) => lon > 150 ? undefined : { x: lon * 10, y: -lat * 10 };
const at = (lon: number, lat: number) => ({ x: lon * 10, y: -lat * 10 });

const feature = (geometry: TGeoJsonLayerGeometry, name?: string): IGeoJsonLayerFeature => ({ geometry, properties: name === undefined ? {} : { name } });

const layerOf = (id: string, features: IGeoJsonLayerFeature[], style: Partial<IGeoJsonLayer> = {}): IGeoJsonLayer => ({
    ...GeoJsonLayerUtil.create(id, features, 0xffffff),
    id,
    labelField: 'name',
    ...style,
});

const square = (lon: number, lat: number, size: number): number[][] => [[lon, lat], [lon + size, lat], [lon + size, lat + size], [lon, lat + size], [lon, lat]];

describe('LabelPickUtil', () => {

    it('finds a point within the tolerance and puts the label onto it', () => {
        const cities = layerOf('cities', [feature({ type: 'Point', coordinates: [10, 20] }, 'Ten')]);
        // 5 px off
        const near = at(10.3, 20.4);
        expect(LabelPickUtil.pick([cities], near.x, near.y, { lon: 10.3, lat: 20.4 }, project)).toEqual({ text: 'Ten', lon: 10, lat: 20, layerId: 'cities', feature: cities.features[0] });
        // 8 px off
        const far = at(10.8, 20);
        expect(LabelPickUtil.pick([cities], far.x, far.y, { lon: 10.8, lat: 20 }, project)).toBeUndefined();
    });

    it('takes the first layer top down with a feature in reach, so polygons never cover points', () => {
        const cities = layerOf('cities', [feature({ type: 'Point', coordinates: [10, 20] }, 'Ten')]);
        const countries = layerOf('countries', [feature({ type: 'Polygon', coordinates: [square(0, 10, 20)] }, 'Squareland')]);
        const onCity = at(10.2, 20);
        expect(LabelPickUtil.pick([cities, countries], onCity.x, onCity.y, { lon: 10.2, lat: 20 }, project)?.text).toBe('Ten');
        // inside the polygon, away from the city: the polygon's name, where clicked
        const inside = at(5, 15);
        expect(LabelPickUtil.pick([cities, countries], inside.x, inside.y, { lon: 5, lat: 15 }, project)).toEqual({ text: 'Squareland', lon: 5, lat: 15, layerId: 'countries', feature: countries.features[0] });
    });

    it('leaves out hidden layers, layers without a label field and features without a name', () => {
        const point = { type: 'Point' as const, coordinates: [10, 20] };
        const p = at(10, 20);
        expect(LabelPickUtil.pick([layerOf('a', [feature(point, 'A')], { visible: false })], p.x, p.y, undefined, project)).toBeUndefined();
        expect(LabelPickUtil.pick([layerOf('b', [feature(point, 'B')], { labelField: undefined })], p.x, p.y, undefined, project)).toBeUndefined();
        expect(LabelPickUtil.pick([layerOf('c', [feature(point), feature(point, ' ')])], p.x, p.y, undefined, project)).toBeUndefined();
        // the next layer down is searched then
        expect(LabelPickUtil.pick([layerOf('c', [feature(point)]), layerOf('d', [feature(point, 'D')])], p.x, p.y, undefined, project)?.text).toBe('D');
    });

    it('finds the closest place along a line, also on long segments and off the globe', () => {
        const route = layerOf('route', [feature({ type: 'LineString', coordinates: [[0, 0], [40, 0]] }, 'Equator')]);
        const p = at(23.7, 0.4);
        const picked = LabelPickUtil.pick([route], p.x, p.y, undefined, project);
        expect(picked?.text).toBe('Equator');
        expect(picked?.lon).toBeCloseTo(23.7, 6);
        expect(picked?.lat).toBeCloseTo(0, 6);
    });

    it('finds a polygon only with the pointer inside, not in its hole nor next to its outline', () => {
        const ring = layerOf('ring', [feature({ type: 'Polygon', coordinates: [square(0, 0, 20), square(5, 5, 10)] }, 'Ring')]);
        const inHole = at(10, 10);
        expect(LabelPickUtil.pick([ring], inHole.x, inHole.y, { lon: 10, lat: 10 }, project)).toBeUndefined();
        // 4 px inside the hole, next to its edge
        const nearEdge = at(5.4, 10);
        expect(LabelPickUtil.pick([ring], nearEdge.x, nearEdge.y, { lon: 5.4, lat: 10 }, project)).toBeUndefined();
        // inside, the label goes where the pointer is
        const inside = at(2.5, 10);
        expect(LabelPickUtil.pick([ring], inside.x, inside.y, { lon: 2.5, lat: 10 }, project)).toEqual({ text: 'Ring', lon: 2.5, lat: 10, layerId: 'ring', feature: ring.features[0] });
    });

    it('tests polygons across the antimeridian a full turn either way', () => {
        const rings = [[[170, -10], [-170, -10], [-170, 10], [170, 10], [170, -10]]];
        expect(LabelPickUtil.isInside(rings, 175, 0)).toBe(true);
        expect(LabelPickUtil.isInside(rings, -175, 0)).toBe(true);
        expect(LabelPickUtil.isInside(rings, 0, 0)).toBe(false);
    });

    it('does not find what can not be seen', () => {
        const hidden = layerOf('hidden', [feature({ type: 'Point', coordinates: [160, 0] }, 'Far')]);
        expect(LabelPickUtil.pick([hidden], 1600, 0, undefined, project)).toBeUndefined();
    });

});
