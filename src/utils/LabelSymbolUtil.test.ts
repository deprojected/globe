import { GroundLabelUtil } from './GroundLabelUtil';
import { GreatCircleUtil } from './GreatCircleUtil';
import { LabelSymbolUtil } from './LabelSymbolUtil';
import { SymbolUtil } from './SymbolUtil';

describe('LabelSymbolUtil', () => {

    afterEach(() => {
        delete (globalThis as any).window;
    });

    it('has defaults as labels looked before: a dot on the ground and at great circles, the owner color for flights and eclipses', () => {
        const defaults = LabelSymbolUtil.defaults();
        expect(defaults.ground.leader).toMatchObject({ dotSize: 6, colorFromOwner: false, width: 1.5 });
        expect(defaults.flight.leader).toMatchObject({ dotSize: 0, colorFromOwner: true });
        expect(defaults.eclipse.leader.colorFromOwner).toBe(true);
        expect(defaults.circle.text).toMatchObject({ size: 17, opacity: 0.9, haloWidth: 4 });
        // a copy every time
        defaults.ground.text.size = 30;
        expect(LabelSymbolUtil.defaults().ground.text.size).toBe(17);
    });

    it('resolves the leader color: the label\'s own, else the owner\'s if the base says so and there is one, else the base\'s', () => {
        const { flight, ground } = LabelSymbolUtil.defaults();
        expect(LabelSymbolUtil.resolve(flight, undefined, 0xff0000).leader.color).toBe(0xff0000);
        expect(LabelSymbolUtil.resolve(flight, undefined).leader.color).toBe(flight.leader.color);
        expect(LabelSymbolUtil.resolve(ground, undefined, 0xff0000).leader.color).toBe(ground.leader.color);
        expect(LabelSymbolUtil.resolve(flight, { leader: { color: 0x00ff00 } }, 0xff0000).leader.color).toBe(0x00ff00);
        const resolved = LabelSymbolUtil.resolve(ground, { text: { size: 24 }, leader: { dashed: true } });
        expect(resolved.text).toMatchObject({ type: 'text', size: 24, color: ground.text.color });
        expect(resolved.leader).toMatchObject({ type: 'leader', dashed: true, dotSize: 6 });
    });

    it('sanitizes stored base symbols, invalid or missing values from the defaults', () => {
        const styles = LabelSymbolUtil.sanitize({
            ground: { text: { size: 'big', color: 0x112233, haloOpacity: 3 }, leader: { width: 3, colorFromOwner: true, extra: 1 } },
            flight: null,
        });
        const defaults = LabelSymbolUtil.defaults();
        expect(styles.ground.text).toEqual({ ...defaults.ground.text, color: 0x112233 });
        expect(styles.ground.leader).toEqual({ ...defaults.ground.leader, width: 3, colorFromOwner: true });
        expect(styles.flight).toEqual(defaults.flight);
        expect(LabelSymbolUtil.sanitize({ circle: { visible: false }, eclipse: { visible: 'no' } })).toMatchObject({ circle: { visible: false }, eclipse: { visible: true }, ground: { visible: true } });
        expect(LabelSymbolUtil.resolve({ ...defaults.circle, visible: false }, { text: { size: 30 } }).visible).toBe(false);
        expect(LabelSymbolUtil.sanitize(undefined)).toEqual(defaults);
    });

    it('sanitizes overrides, keeping valid values only, undefined if none is', () => {
        expect(LabelSymbolUtil.sanitizeOverride({ text: { size: 20, type: 'x' }, leader: { colorFromOwner: false, dotSize: -1 } })).toEqual({ text: { size: 20 } });
        expect(LabelSymbolUtil.sanitizeOverride({ leader: { dashed: 'yes' } })).toBeUndefined();
        expect(LabelSymbolUtil.sanitizeOverride(42)).toBeUndefined();
    });

    it('keeps overrides with stored labels and great circles', () => {
        const map = new Map<string, string>();
        (globalThis as any).window = { localStorage: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } } };
        GroundLabelUtil.save([{ id: 'a', text: 't', lon: 1, lat: 2, visible: true, length: 50, labelSymbol: { text: { color: 0xff0000, bogus: 1 } as any } }]);
        expect(GroundLabelUtil.load()[0].labelSymbol).toEqual({ text: { color: 0xff0000 } });
        const circle = GreatCircleUtil.sanitize({ id: 'c', from: { text: 'a', lon: 0, lat: 0 }, to: { text: 'b', lon: 10, lat: 10 }, labelSymbol: { leader: { width: 2 } } });
        expect(circle?.labelSymbol).toEqual({ leader: { width: 2 } });
        const plain = GreatCircleUtil.sanitize({ id: 'c', from: { text: 'a', lon: 0, lat: 0 }, to: { text: 'b', lon: 10, lat: 10 } });
        expect(plain).not.toHaveProperty('labelSymbol');
    });

    it('edits text and leader symbols and their overrides through SymbolUtil', () => {
        const { ground } = LabelSymbolUtil.defaults();
        expect(SymbolUtil.set(ground.text, 'haloWidth', 8).haloWidth).toBe(8);
        expect(SymbolUtil.set(ground.leader, 'dotSize', 0).dotSize).toBe(0);
        // not a property of a leader
        expect(SymbolUtil.set(ground.leader, 'haloWidth', 8)).toBe(ground.leader);
        const override = SymbolUtil.setOverride(undefined, 'haloColor', 0xffffff);
        expect(override).toEqual({ haloColor: 0xffffff });
        expect(SymbolUtil.resetOverride(override, 'haloColor')).toBeUndefined();
    });

    it('loads what was saved', () => {
        const map = new Map<string, string>();
        (globalThis as any).window = { localStorage: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } } };
        const styles = LabelSymbolUtil.defaults();
        styles.eclipse.text.color = 0x123456;
        expect(LabelSymbolUtil.save(styles)).toBe(true);
        expect(LabelSymbolUtil.load()).toEqual(styles);
    });

});
