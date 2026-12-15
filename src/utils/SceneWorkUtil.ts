/**
 * work the scene does after a change before it shows it (i.e. building a layer's lines on the terrain), so a rendered frame can wait for it
 *
 * @author deprojected
 * @since 15.12.2026
 */
export class SceneWorkUtil {

    private static pending = 0;
    private static waiting: (() => void)[] = [];

    /**
     * mark work as started, the returned function marks it as done (calling it again does nothing)
     */
    static begin(): () => void {
        SceneWorkUtil.pending++;
        let done = false;
        return () => {
            if (done) {
                return;
            }
            done = true;
            SceneWorkUtil.pending--;
            if (SceneWorkUtil.pending === 0) {
                const waiting = SceneWorkUtil.waiting;
                SceneWorkUtil.waiting = [];
                waiting.forEach(resolve => resolve());
            }
        };
    }

    static isIdle(): boolean {
        return SceneWorkUtil.pending === 0;
    }

    /**
     * resolves once no work is pending, or after maxMs at the latest (true if it was idle by then)
     */
    static whenIdle(maxMs = 10000): Promise<boolean> {
        if (SceneWorkUtil.pending === 0) {
            return Promise.resolve(true);
        }
        return new Promise(resolve => {
            const timeout = setTimeout(() => {
                SceneWorkUtil.waiting = SceneWorkUtil.waiting.filter(w => w !== onIdle);
                resolve(false);
            }, maxMs);
            const onIdle = () => {
                clearTimeout(timeout);
                resolve(true);
            };
            SceneWorkUtil.waiting.push(onIdle);
        });
    }

}
