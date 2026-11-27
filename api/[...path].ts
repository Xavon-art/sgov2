import { createApp } from "../server/app.js";

/**
 * Vercel entrypoint for the Vite + Express app.
 *
 * Static files are served from dist/client by Vercel; API requests and SPA
 * fallback routes reach this function, which reuses the same Express app as
 * `npm start`.
 */
export default createApp();
