<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/60077c01-a4b9-4f92-b30e-8ab82b48d13a

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Runtime data

The JSON-backed application state is stored in `data/buildx-db.json` during local development. In production, the default storage directory is the operating system's temporary directory; set `BUILDX_DATA_DIR` to override it when your host provides a writable persistent volume. Temporary storage on serverless hosts is per-instance and may be cleared when an instance restarts, so use a shared database or persistent volume when production data must survive restarts or be consistent across instances.
