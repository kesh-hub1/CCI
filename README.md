<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/d39ae63b-4edd-40e3-8f9f-10ea839dfef3

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Test on Devices on the Same Network

The development server listens on all network interfaces on port `3002` by default (or the
configured `PORT`), so devices on the same Wi-Fi or local network can use the same running app
and backend:

1. Start the server on the host computer with `npm run dev` and keep it running.
2. On Windows, run `ipconfig` on the host computer and note its IPv4 address.
3. On each other device on the same network, open `http://<host-ipv4-address>:3002`.
4. If Windows Firewall prompts you, allow Node.js on private networks (TCP port `3002` by default).

All devices connect to the host computer's Express server and SQLite database; users should sign
in separately on each device. This is for trusted local-network testing only—do not expose the
development server or its database directly to the public internet. OAuth providers may also need
the local-network address configured as an allowed redirect URL.

For access from different networks, use the included [Render Blueprint](./render.yaml) to deploy
the app and API behind HTTPS. Connect this source to a Git repository, then create a Blueprint in
Render from that repository. The Blueprint provisions one web service with a persistent disk for
SQLite, which is required because live updates use the server's in-memory event stream. Do not
scale it to multiple instances or run a separate copy on each device.

After deployment, add the required secret environment variables in the Render Dashboard (never
commit `.env` files), configure production OAuth redirect URLs, and share the generated HTTPS URL.
All devices then use the same server and database. Saved account changes are pushed to other
signed-in sessions; unsent form text and browser navigation are not mirrored. Local `data/*.db`
files are excluded from Git and are not automatically copied to the hosted service.
