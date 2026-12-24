# Samudra Drishti - 3D Subsurface Ocean Temperature Reconstruction

AI deep-learning framework for reconstructing 3D subsurface ocean profiles (0-2000 m) from 2D satellite observations (SST/SSH). Built for **MoES SIH26066**.

## Stack

- `index.html` / `app.js` / `style.css` - interactive map UI (Leaflet + Plotly)
- `server.py` - FastAPI inference/export server (CSV & NetCDF)
- `land_mask_data.js` - land-mask dataset used by the map

## Run

```bash
pip install fastapi uvicorn numpy
python server.py
```

Then open `index.html`.

> The large CMEMS `.nc` datasets are not included in this repo; place them in `Oceam_Embed/` if you need the full pipeline.

## Local preview

Run serve.bat (requires Python) or 
px serve . to preview at http://localhost:8080.
