import { BufferUtil } from './BufferUtil';
import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';
import { ToolSourceUtil } from './ToolSourceUtil';
import { TriangleUtil } from './TriangleUtil';

const land = GeoJsonLayerUtil.create('countries', [{ geometry: { type: 'Polygon', coordinates: [[[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]]] }, properties: { name: 'land' } }], 0, 'polygon');
const drawn = { ...GeoJsonLayerUtil.create('mine', land.features, 0, 'polygon'), id: 'mine', drawn: true };
const buffer = BufferUtil.addRadius(BufferUtil.create('here', { type: 'Point', coordinates: [10, 10] }, 1000), 300)!;
const triangle = TriangleUtil.create([{ text: 'x', lon: 5, lat: 5 }, { text: 'y', lon: 15, lat: 5 }, { text: 'z', lon: 10, lat: 18 }]);
const content = { geoJsonLayers: [land, drawn], triangles: [triangle], buffers: [buffer] };
const originsAt = (lon: number, lat: number, c = content) => ToolSourceUtil.find(c, lon, lat).map(s => s.origin);

describe('ToolSourceUtil', () => {

    it('finds all polygons at a place, drawn ones and the smallest buffer first', () => {
        expect(ToolSourceUtil.find(content, 10, 10).map(s => s.name)).toEqual(['land', 'here 300 km', 'here 1,000 km', TriangleUtil.toListText(triangle), 'land']);
        expect(originsAt(10, 10)).toEqual(['mine', 'buffer', 'buffer', 'triangle', 'countries']);
        expect(originsAt(1, 19)).toEqual(['mine', 'countries']);
        expect(originsAt(-60, 0)).toEqual([]);
        ToolSourceUtil.find(content, 10, 10).forEach(source => expect(source.toParts()).toHaveLength(1));
    });

    it('leaves out what is hidden', () => {
        expect(originsAt(10, 10, { geoJsonLayers: [{ ...land, visible: false }], triangles: [{ ...triangle, visible: false }], buffers: [{ ...buffer, visible: false }] })).toEqual([]);
    });

});
