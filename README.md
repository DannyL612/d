# NQ Terminal

A website for the CONT/FADE ALGO indicator: NQ charts, Fade and Continuation signals, backtests, alerts and market context. It runs on free GitHub hosting, with no server to start. Analytics and paper trading only. It can't place orders.

## How it works

- **Website** (`index.html`, `js/`): plain JavaScript on GitHub Pages. Settings are saved in each browser.
- **Cloud monitor** (`worker/run.mjs`, `.github/workflows/monitor.yml`): runs about every 10 minutes while futures trade. It saves candles, signals, news and alerts to the `data` branch, which the website reads.
- **Engine** (`js/engine.js`): a port of `pine/cont-fade-algo.pine`, shared by the website, the monitor and the tests.

## Change something

| To change | Do this |
|---|---|
| The indicator | Edit `pine/cont-fade-algo.pine` and make the same change in `js/engine.js`. The Tests workflow fails if they disagree. |
| Which cloud alerts are sent, quiet hours, price levels, strategy settings | Edit `config.json` |
| Where alerts go | Settings > Secrets and variables > Actions: `NTFY_TOPIC` (and optional `NTFY_EMAIL`), `DISCORD_WEBHOOK`, or `TELEGRAM_TOKEN` and `TELEGRAM_CHAT` |

## Run the tests

    npm install
    npm test            # engine, time zones, money maths, cloud monitor
    npm run parity      # engine against the real Pine script

To try the site locally: `node tests/devdata.mjs`, then serve this folder. That data is made up and never deployed.

## Limits

- Market data comes from an unofficial Yahoo Finance feed. It is about 10 minutes behind, can stop without notice, and leaves out roughly ten minutes around midnight New York time.
- The strategy reads 7-minute candles, which need 1-minute data. The feed offers about 10 days of it, and the monitor keeps adding to that.
- GitHub may start scheduled runs late, and pauses schedules after 60 days without repository activity.
- This repository and the site are public.

Third-party: [Lightweight Charts](https://github.com/tradingview/lightweight-charts) by TradingView (Apache 2.0), Archivo font (OFL). PineTS (AGPL) is used only by the tests and is not part of the website.

## Bitcoin odds (`btc/`)

Live chances for Kalshi's Bitcoin price markets, worked out in the browser from Coinbase, Kraken, Gemini and Deribit. Kalshi's odds are never used. `btc/model.js` is the maths, `worker/btc.mjs` saves the list of open markets and re-tests the model, `tests/btc.test.mjs` checks both. Timed markets (5 and 15 minute, hourly, daily, weekly) follow a fixed timetable, so they work even when the saved list is late.
