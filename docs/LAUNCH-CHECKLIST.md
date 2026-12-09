# Owner inputs and launch tasks

- Supply the final SVG/PNG logo and favicon.
- Supply approved photographs and optional compressed hero video. Current imagery is illustrative and generated.
- Replace three sample project profiles with approved case studies; confirm location, scope, technology and results.
- Confirm service wording and supported platforms. Credential records in `data/site.ts` are all unverified and not published as badges.
- Supply founder biography and optional portrait; approve all experience claims.
- Confirm business email, phone and official social profile URLs. No street address is displayed.
- Confirm service area and travel policy.
- Replace demo rental catalog, quantities and request limits with actual equipment data. Supply manufacturer, model, specs, condition, accessories, imagery and rates.
- Replace demo shop listings with inspected stock and condition reports. Approve prices and statuses.
- Approve privacy and terms drafts, data retention and deletion procedures, rental agreements and sales terms.
- Configure Supabase, execute the migration and verify RLS denies anonymous and ordinary authenticated access.
- Configure Turnstile and exact domain; enable appropriate hosting/WAF rate limits. Current application throttle is per instance only.
- Set the canonical public URL, custom domain and HTTPS.
- Verify all four form types in the deployed environment and confirm records in Supabase. Live Supabase and Turnstile could not be exercised without owner credentials.
- Email for every request is built in (Resend). Create the account, verify the sending domain, set `RESEND_API_KEY` (and `NOTIFY_TO` / `NOTIFY_FROM` if the defaults are wrong), then send a test request and read the email. Without the key, requests are only in Supabase.
- Room planner (`/integration/planner`): the client downloads a PDF and sends the plan from the page. The page is out of search results (`noindex`), the navigation and the sitemap on purpose. To publish it, remove `robots` in `app/integration/planner/page.tsx`, add the page to the navigation and to `app/sitemap.ts`. Before that, send a test plan from the live site and check the email with the detailed estimate and its staff link.
- Verify final media, mobile layout, keyboard access and any future analytics consent requirements.

Do not remove sample labels merely to make the site appear finished. Publish approved factual content first.
