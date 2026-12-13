import { TSymbol } from '../components/types/IGeoJsonLayer';
import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';
import { SymbolUtil } from './SymbolUtil';

describe('SymbolUtil', () => {

    const fill = GeoJsonLayerUtil.defaultSymbol('polygon', 0x123456);

    it('reads and sets properties of symbols, also of a fill outline, ignoring those of other types', () => {
        expect(SymbolUtil.get(fill, 'outline.width')).toBe(1.5);
        const wider = SymbolUtil.set(fill, 'outline.width', 3);
        expect(SymbolUtil.get(wider, 'outline.width')).toBe(3);
        expect(SymbolUtil.get(fill, 'outline.width')).toBe(1.5);
        const point: TSymbol = { type: 'point', color: 0, opacity: 1, size: 4, bandOpacity: 1, bandWidth: 0 };
        expect(SymbolUtil.set(point, 'width', 3)).toBe(point);
        expect(SymbolUtil.set(point, 'size', 6)).toEqual({ ...point, size: 6 });
    });

    it('keeps overrides sparse: set adds a property, reset removes it, nothing left gives undefined', () => {
        let override = SymbolUtil.setOverride(undefined, 'outline.color', 0xff0000);
        override = SymbolUtil.setOverride(override, 'opacity', 0.5);
        expect(override).toEqual({ outline: { color: 0xff0000 }, opacity: 0.5 });
        expect(SymbolUtil.getOverride(override, 'outline.color')).toBe(0xff0000);
        expect(SymbolUtil.getOverride(override, 'outline.width')).toBeUndefined();
        override = SymbolUtil.resetOverride(override, 'outline.color')!;
        expect(override).toEqual({ opacity: 0.5 });
        expect(SymbolUtil.resetOverride(override, 'opacity')).toBeUndefined();
    });

});
