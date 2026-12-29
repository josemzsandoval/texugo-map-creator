/** Who makes the app, where its code lives, and which release this build is. */
export const AUTHOR_GITHUB = 'josemzsandoval';
export const AUTHOR_URL = `https://github.com/${AUTHOR_GITHUB}`;
export const REPO_URL = `${AUTHOR_URL}/texugo-map-creator`;

/** "version" of package.json, put in by vite.config.ts. */
export const APP_VERSION = __APP_VERSION__;
export const RELEASE_URL = `${REPO_URL}/releases/tag/v${APP_VERSION}`;
