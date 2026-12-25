# Wanger Couples v3
- web/       Mini App -> Cloudflare Pages, output directory `web`. Set SB_URL and SB_KEY (anon) in index.html.
- bot/       Python 3.11+ bot. Secrets only in host environment variables.
- supabase/  Run migrations/ in filename order; deploy functions/tg-auth with BOT_TOKEN and ALLOWED_ORIGIN.
Supabase Auth: disable "Allow new users to sign up"; keep "Confirm email" on.
Not yet verified against a real Supabase project. Do not use real data before the tests pass.
