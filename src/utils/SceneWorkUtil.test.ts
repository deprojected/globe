import { SceneWorkUtil } from "./SceneWorkUtil";

describe('SceneWorkUtil', () => {

    it('is idle once every piece of work is done, each counted once', async () => {
        expect(SceneWorkUtil.isIdle()).toBe(true);
        const a = SceneWorkUtil.begin();
        const b = SceneWorkUtil.begin();
        let idle = false;
        const waiting = SceneWorkUtil.whenIdle().then(result => idle = result);
        a();
        a();
        await Promise.resolve();
        expect(idle).toBe(false);
        expect(SceneWorkUtil.isIdle()).toBe(false);
        b();
        await waiting;
        expect(idle).toBe(true);
        expect(SceneWorkUtil.isIdle()).toBe(true);
    });

    it('stops waiting after the longest wait', async () => {
        const done = SceneWorkUtil.begin();
        expect(await SceneWorkUtil.whenIdle(10)).toBe(false);
        done();
        expect(await SceneWorkUtil.whenIdle(10)).toBe(true);
    });

});
