# Samudra Drishti — Subsurface Ocean Temperature Demo (SIH26066)

Student prototype for **MoES — Smart India Hackathon problem statement SIH26066**
(OceanEmbed: reconstruct subsurface temperature in the North Indian Ocean,
5–30°N / 45–105°E, from surface satellite observations).

## Honest status — read this first

- The **live website** fetches **real surface data** (SST, sea-level height,
  ocean current, waves) from the free
  [Open-Meteo Marine API](https://open-meteo.com/en/docs/marine-weather-api)
  (no API key; data attribution: **DWD / Open-Meteo**) for the point and date
  you pick (last 92 days to +7 days).
- The depth profile shown is a **transparent physics-shaped demo curve**
  (mixed layer + thermocline decay) anchored to the fetched SST.
  It is **not** ResU-Net / deep-learning inference.
- **No accuracy claim is made.** Validation against real Argo profiles
  (RMSE / bias / correlation, as the problem statement requires) is
  **pending** — there is no fabricated benchmark in this repo.
- TCHP / D26 are computed from the demo profile and are illustrative only,
  not operational cyclone guidance.
- Planned next step: train the Channel-to-Depth ResU-Net on
  GLORYS/OSTIA/DUACS-style datasets and validate against independent Argo data.

## Run the website (static, no backend needed)

```bash
git clone https://github.com/haldkardevansh-76/SIH-PROJECT.git
cd SIH-PROJECT
npx serve .
```

Open the URL shown. Surface data is fetched in the browser from Open-Meteo,
so an internet connection is required. On Windows you can also run `serve.bat`
(static file server only).

## Optional local API server

`server.py` is an optional local FastAPI helper (demo profile + CSV/NetCDF
export). It is **not** used by the deployed website.

```bash
pip install -r requirements.txt
python server.py   # http://127.0.0.1:8000
```

Notes / missing pieces, disclosed:

- Local CMEMS NetCDF files (`Oceam_Embed/*.nc`) and a trained model
  (`ocean_model.pth`) are **not in this repo**. Without them the server uses
  clearly-labelled demo constants for surface values.
- No full pickled PyTorch model is loaded (pickle code-execution risk).
  A future model must ship architecture code + a `state_dict` loaded with
  `weights_only=True`.
- The server only serves a whitelist of static files and binds to localhost.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript, Leaflet (canvas charts, no Plotly) |
| Surface data | Open-Meteo Marine API (DWD / Open-Meteo), no key |
| Optional backend | Python, FastAPI (`server.py`) |

## AI / tools disclosure

AI coding assistants were used while building this prototype (code generation,
debugging and review). The deep-learning reconstruction model described in the
problem statement has **not** been trained or deployed yet; anything labelled
"demo profile" in the UI is a physics-shaped curve, not model output.

## Project structure

```text
├── index.html         # Map UI entry point
├── app.js             # Frontend logic + Open-Meteo fetch + demo profile
├── style.css          # Styling
├── land_mask_data.js  # Land-mask polygons
├── server.py          # Optional local FastAPI demo/export server
├── requirements.txt   # Python deps for server.py
└── serve.bat          # Windows static server shortcut
```
