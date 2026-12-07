# Baghdad Digital Twin

A 3D digital twin of Al-Karrada, Al-Jadriyah and the University of Baghdad campus. It simulates heat, traffic, electricity and air quality hour by hour, so you can try a scenario (heatwave, rush hour, more trees, white roofs) and compare the results before anything is built.

Live site: https://alizaid008.github.io/baghdad-digital-twin/

## Pages

- **Present** – the project presentation, played on top of the live 3D city
- **Scenario lab** – pick a real 2025 day or build your own scenario and read 11 results
- **Explore** – move freely through the city and click any building
- **Compare** – saved scenarios side by side, by district and by hour
- **Benchmarks** – the model checked against satellite, air-quality and electricity data
- **AI forecast** – a small neural network that forecasts tomorrow's hourly temperature
- **Campus** – the University of Baghdad and the Presidency Tower
- **Data** – every source and every model assumption

## Data

OpenStreetMap and Microsoft/Overture building footprints, ESA WorldCover, Meta canopy height, Landsat surface temperature, Sentinel-2 NDVI, WorldPop, Open-Meteo ERA5 weather for 2025 and CAMS air quality. Traffic, electricity and NO₂ per zone are simulated and calibrated; the Data page explains how.

## Running it locally

It is a static site. Serve the folder with any web server, for example:

```
python -m http.server 8000
```

then open http://localhost:8000.

## Team

Ali Zaid Mohammed Ali, Hassan Saeed Mohammed Hussain, Ahmed Haider Kadhim. Supervisor: Dr. Jalal Sadoon.
College of Artificial Intelligence, University of Baghdad.
