import express from "express";
import serverless from "serverless-http";
import { createApp } from "./app";

/**
 * Netlify rewrites `/api/*` to `/.netlify/functions/api/api/*` and `/activate`
 * to `/.netlify/functions/api/activate`. Stripping only the function prefix
 * leaves the public path (`/api/...` or `/activate`) that Express registered.
 */
const FUNCTION_PREFIX = "/.netlify/functions/api";

const app = createApp();

const wrapper = express();
wrapper.disable("x-powered-by");
wrapper.use((req, _res, next) => {
  if (req.url.startsWith(FUNCTION_PREFIX)) {
    req.url = req.url.slice(FUNCTION_PREFIX.length) || "/";
  }
  next();
});
wrapper.use(app);

export const handler = serverless(wrapper);
