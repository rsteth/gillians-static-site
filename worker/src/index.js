import { createApp } from './app.js';
import { githubStore } from './github.js';
export default { fetch: createApp({ store: githubStore }) };
