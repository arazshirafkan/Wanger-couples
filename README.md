# Couples app (Telegram Mini App + bot)
- web/       Mini App (static page) -> Cloudflare Pages / Netlify
- bot/       Python bot -> Railway / Fly.io / VPS (env vars come from the host, never from git)
- supabase/  schema.sql -> run once in the Supabase SQL Editor
Secrets (BOT_TOKEN, SUPABASE_SERVICE_KEY) live only in the host's environment settings.
