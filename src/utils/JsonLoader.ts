import { LoadProgressUtil } from "./LoadProgressUtil";

/**
 * helper type that that loads json-content
 */
export class JsonLoader {

    /**
     * load from the given url and return a promise resolving to the parsed json, to be validated by the caller
     * @param url
     */
    async load(url: string): Promise<unknown> {
        console.debug('☁ loading', url);
        // downloaded through the load progress, so the loading indicator can show received bytes
        const blob = await LoadProgressUtil.fetchBlob(url);
        return JSON.parse(await blob.text());
    }

}