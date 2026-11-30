# Campaign Studio

A browser-based email campaign reporting workspace. Import CSV, XLS, and XLSX reports, inspect campaign and sender performance, review data quality, and export CSV, Excel, or PDF reports.

## Run locally

Requirements: Node.js 20.19+ or 22.12+.

```powershell
cd web
npm install
npm run dev
```

Open the local address printed by Vite.

## Deploy to Vercel

1. Import this repository into Vercel.
2. Set **Root Directory** to `web`.
3. Keep the framework preset as **Vite**.
4. Use `npm run build` as the build command and `dist` as the output directory.
5. Deploy.

The `web/vercel.json` file includes the single-page-app fallback for direct page loads.

## Data privacy and history

CSV and Excel files are parsed in a browser Web Worker. Their contents are not uploaded to Vercel or an application server. Saved report history is held in IndexedDB on the current browser and device; it does not sync. Clearing browser data removes that history. Export important reports for safekeeping.

## Supported report fields

The import engine retains only the approved campaign fields: Type, Campaign name (also accepts `Campaign`), From name, From email, Reply to, Subject, Send at, Started at, Finished at, Status, List, Recipients, Sent, Delivered, Opens, Clicks, Bounces, and Unsubs. Other columns are counted as unused and excluded. Counts with parenthesized percentages, for example `1,200 (100%)`, are read as the count.

## Checks

```powershell
cd web
npm test
npm run lint
npm run build
```

