# Baghdad Digital Twin

A 3D digital twin of Al-Karrada, Al-Jadriyah and the University of Baghdad campus. It simulates heat, traffic, electricity and air quality hour by hour, so you can try a scenario (heatwave, rush hour, more trees, white roofs) and compare the results before anything is built.

Live site: https://alizaid008.github.io/baghdad-digital-twin/

![The home page: the Tigris on the hottest day of 2025](screenshots/home.jpg)

## Pages

- **Scenario lab** – pick a real 2025 day or build your own scenario and read 11 results
- **Explore** – move freely through the city and click any building
- **Compare** – saved scenarios side by side, by district and by hour
- **Benchmarks** – the model checked against satellite, air-quality and electricity data
- **AI forecast** – a small neural network that forecasts tomorrow's hourly temperature
- **Campus** – the gate and the Presidency Tower up close, and the whole University of Baghdad campus
- **Data** – every source and every model assumption

## Data

OpenStreetMap and Microsoft/Overture building footprints, ESA WorldCover, Meta canopy height, Landsat surface temperature, Sentinel-2 NDVI, WorldPop, Open-Meteo ERA5 weather for 2025 and CAMS air quality. Traffic, electricity and NO₂ per zone are simulated and calibrated; the Data page explains how.

## The 3D city

`city.js` draws the city with three.js. The light, dust and colours come from our short film "The day we ran twice", which was rendered in Blender from the same map, so the site and the film look like one place. Ground, walls, trees and cars are baked once with the scripts in `tools/` and saved in `assets/city/`. The university entrance in Explore is in `entrance.js`, a lighter copy of the campus gate placed on its mapped spot (`tools/bake_gate.py`). The gate and the tower live in `uob/` and load only when the Campus page opens.

The picture steps down a level by itself if the computer is slow. Add `?check` to the address to open `window.twin`, which jumps to any view or hour for testing.

## Running it locally

It is a static site. Serve the folder with any web server, for example:

```
python -m http.server 8000
```

then open http://localhost:8000.

## Team

Ali Zaid Mohammed Ali, Hassan Saeed Mohammed Hussain, Ahmed Haider Kadhim. Supervisor: Dr. Jalal Sadoon.
College of Artificial Intelligence, University of Baghdad.
