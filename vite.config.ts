import { defineConfig, type Plugin } from 'vite';
import { readFileSync, existsSync } from 'node:fs';

// Local dev only: serve api/*.ts handlers through Vite, same shape as Vercel functions.
function localApi(): Plugin {
  return {
    name: 'local-api',
    configureServer(server) {
      // Reads FIREWORKS_API_KEY from the environment, or from .env.local (or the file CHIEF_ENV_FILE names).
      const envFile = process.env.CHIEF_ENV_FILE ?? '.env.local';
      if (!process.env.FIREWORKS_API_KEY && existsSync(envFile)) {
        for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
          const m = line.match(/^([A-Z_]+)=(.*)$/);
          if (m) process.env[m[1]] = m[2].trim();
        }
      }
      server.middlewares.use(async (req, res, next) => {
        const m = req.url?.match(/^\/api\/(\w+)/);
        if (!m || req.method !== 'POST') return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${m[1]}.ts`);
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const request = new Request('http://local' + req.url, { method: 'POST', body: Buffer.concat(chunks), headers: { 'Content-Type': 'application/json' } });
          const out: Response = await mod.POST(request);
          res.statusCode = out.status;
          out.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(await out.text());
        } catch {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: 'Something went wrong on our side.' }));
        }
      });
    },
  };
}

export default defineConfig({ plugins: [localApi()] });
