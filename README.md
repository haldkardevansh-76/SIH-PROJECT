# Samudra Drishti — 3D Subsurface Ocean Temperature Reconstruction

[![Python](https://img.shields.io/badge/Python-FastAPI-009688.svg?style=flat&logo=fastapi)](https://fastapi.tiangolo.com)
[![JavaScript](https://img.shields.io/badge/JavaScript-Leaflet_%2B_Plotly-F7DF1E.svg?style=flat&logo=javascript)](https://leafletjs.com)

An AI deep-learning framework for reconstructing 3D subsurface ocean profiles
(0–2000 m) from 2D satellite observations (SST/SSH).

Built for **MoES — Smart India Hackathon (SIH26066)**.

## Features

- Interactive map UI for exploring ocean regions and land masks
- 3D subsurface temperature reconstruction from surface satellite data
- Export results as CSV / NetCDF via the FastAPI server

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript — Leaflet + Plotly |
| Backend | Python, FastAPI (`server.py`) |
| Data | `land_mask_data.js`, satellite SST/SSH observations |

## Getting Started

### Run the UI

```bash
git clone https://github.com/haldkardevansh-76/SIH-PROJECT.git
cd SIH-PROJECT
npx serve .
```

Then open the URL shown in your terminal.

On Windows you can also run `serve.bat`.

### Run the API server

```bash
python server.py
```

## Project Structure

```text
samudra-drishti/
├── index.html         # Map UI entry point
├── app.js             # Frontend logic
├── style.css          # Styling
├── land_mask_data.js  # Land-mask dataset
└── server.py          # FastAPI inference / export server (CSV & NetCDF)
```
