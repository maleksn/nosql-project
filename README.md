# Daroub Palestine | NoSQL heritage tourism

An Arabic tourism prototype with 20 photographed destinations across six areas. Visitors can search by meaning, book a tour, a one-night stay or both, read site descriptions and submit reviews. A database monitor shows how each operation affects four databases.

## Project structure

The four modules share a common prototype. Running the full platform requires all four modules.

| Area | Main files | Responsibilities |
| --- | --- | --- |
| MongoDB | db/mongo.mjs, db/init.mjs, db/users.mjs, db/survey.mjs, db/samples.mjs, public/app.js | Transactions, profiles and booking state |
| Redis | db/redis.mjs, encoder/, public/monitor.js | Ranking, vectors and the command log |
| InfluxDB | db/influx.mjs, public/views.js, db/schema.mjs | Time windows, events and reports |
| Neo4j and integration | db/neo4j.mjs, db/actions.mjs, db/discovery.mjs, server.mjs | Traversals, shared seed, synchronization and deployment |

## Run with Docker Desktop

Use Docker Desktop with Linux containers on Windows x64. Allow about 8 GB of Docker memory. Run these commands from the folder containing `compose.yaml`.

```powershell
docker compose up -d --build --wait
docker compose ps
```

The first build downloads images, Python packages and a multilingual ONNX model. It can take several minutes. There is no API key, local Node installation or manual data import. The setup container exits with code 0 after replica-set initialization. The first application worker prepares the schema, seed versions and search vectors before the second worker starts.

| Address | Purpose |
| --- | --- |
| [Visitor platform](http://localhost:3080/) | Explore, search, book, manage a profile, view local recommendations and explore statistics |
| [Database monitor](http://localhost:3080/monitor) | Confirm requests, record attendance, inspect changes and the command log |
| [Four schemas](http://localhost:3080/scheme) | Switch among MongoDB, Neo4j, InfluxDB and Redis |
| [Schema API](http://localhost:3080/api/scheme) | Read live metadata, counts and replica state as JSON |
| [Health](http://localhost:3080/health) | See which Node worker handled the request |

Use `docker compose stop` to stop. Use `docker compose up -d --no-build --pull never --wait` to restart from local images. Named volumes retain data. Deleting volumes removes the stored records. If port 3080 is occupied, set `$env:PORT="3081"` in PowerShell before starting and use that port in the links.

## Check the implementation

```powershell
docker compose exec -T app node db/lab.mjs
docker compose exec -T -e BASE_URL=http://gateway app node tests/smoke.mjs
docker compose logs --tail 30 app app2 encoder
```

The lab performs CRUD on temporary examples and runs one complex query per database. The smoke test exercises the gateway, both workers, three MongoDB nodes, schema API, recommendations, search, analytics and monitoring. Run it after the gateway is ready.

- [Native database commands, schemas and queries](COMMANDS.md)
- [Architecture, consistency, CAP, PACELC and indexing](DESIGN.md)
- [Initial dataset](db/init.mjs), [versioned upgrades](db/discovery.mjs), [booking lifecycle](db/mongo.mjs), [cross-store operations](db/actions.mjs), [schema inspection](db/schema.mjs)
- [Vector encoder](encoder/encode.py) uses the quantized [Xenova multilingual MiniLM model](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2) at the revision pinned in its Dockerfile. User queries stay inside the local stack.

## Visit rankings

- All time: GET /api/popular reads the Redis sorted set with ZREVRANGE. Each member is a site and its score counts completed tours. The browser preserves this order when filtering.
- Date range: GET /api/visits-by-date?from=2025-04-01&to=2025-04-30 sums InfluxDB visits by site across both UTC dates and all days between them. Only sites with visits appear. The default example uses April 2025.
- Both views use simulated platform activity, separate from the PCBS survey. A completed tour queues independent updates in MongoDB. The backend tries immediately and retries outstanding tasks every 15 seconds, so the two views can temporarily differ.

## Official survey and sample data

- GET /api/official-statistics reads one PCBS 2025 document from MongoDB (official_statistics). Tables 3 and 4 cover trip duration and destination. Tables 7 and 8 cover reported service availability and satisfaction. These are household percentages. They do not describe individual visitors, hotels or guides.
- The v7 migration keeps the original 3 sample visitors, 54 completed tours and 54 reviews. It adds 497 visitors, 4,946 bookings and 2,946 reviews. A clean setup has 500 test visitors, 5,000 completed bookings (4,000 tours and 1,000 stays) and 3,000 reviews. User activity adds to these totals.
- The generator uses a fixed random seed. Dates span all twelve months of 2025 by completion time. April and July are deliberately busy. A booking can be made before the year starts. Only finished tours add visits to Redis, InfluxDB and Neo4j.
- For new tour reviews we draw sample scores from the table 8 guide responses, mapping very good to 5 through very poor to 1 and excluding unknown answers. Stay scores and all review text are synthetic. No survey participant is linked to a profile.
- Startup runs the import once. Fixed IDs, visit links and point timestamps allow an interrupted import to run again. No volume reset is needed.

## Scope

This prototype runs on localhost. Prices, bookings, guides and ratings are simulated. The monitor and provider controls are trusted local tools without staff authorization. Each new profile gets a unique ID, even when names match. A browser cookie and Redis session give access for 30 minutes from creation. Ending the session or letting it expire returns you to shared visitor V1. Records and bookings remain stored, but the interface cannot reopen a previous profile by name. On upgrade, migration v6 removes legacy credentials and their index without deleting profiles or bookings. Only the gateway publishes a host port. Do not expose this stack to the public internet or enter real personal data. Each site offers one representative tour and guesthouse. Attendance is simulated by the provider and the platform does not enforce capacity, payment or calendar availability. The cluster shares one physical host. Replication and traffic distribution cannot protect against failure of that host.

## References

- [Palestinian Central Bureau of Statistics, Domestic and Outbound Tourism Survey in the West Bank, 2025, Tables 3 and 4](https://www.pcbs.gov.ps/media/wqjf14lo/book2757.pdf#page=33). The official panel transcribes the distribution of West Bank households that made domestic trips by duration and main destination governorate. Percentages are rounded. They are not counts of visitors to individual monuments. They are displayed independently from the simulated InfluxDB reports.
- [PCBS 2025, Tables 7 and 8](https://www.pcbs.gov.ps/media/wqjf14lo/book2757.pdf#page=35). Service availability and satisfaction for seven types of service.
- [Vazirmatn](https://github.com/rastikerdar/vazirmatn), Arabic webfont distributed under the [SIL Open Font License 1.1](public/FONT-LICENSE.txt).
- [Multilingual MiniLM](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2), the local model for semantic ranking.

### Photographs

Wikimedia Commons photographs are stored locally for offline use. Source links point to individual file pages with original metadata. The site uses the supplied JPEG previews, fitted to the layout with CSS. Each photograph retains its own license. The cover shows Jerusalem from the Mount of Olives.

| ID | Photograph and source | Creator | License or reuse terms |
| --- | --- | --- | --- |
| S1 | [Hisham’s Palace](https://commons.wikimedia.org/wiki/File:Hisham_Palace_in_Jericho2.jpg) | Randa Fawzi | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| S2 | [Tell es-Sultan](https://commons.wikimedia.org/wiki/File:Tell_es-sultan.jpg) | Fullo88 at Italian Wikipedia | [Public domain](https://commons.wikimedia.org/wiki/File:Tell_es-sultan.jpg) |
| S3 | [Old City of Hebron](https://commons.wikimedia.org/wiki/File:Hebron_Old_city-souq.jpg) | Obada A Zatari | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| S4 | [Wadi Qelt](https://commons.wikimedia.org/wiki/File:WadiKelt_ST_06.jpg) | Ester Inbar | [Attribution](https://commons.wikimedia.org/wiki/File:WadiKelt_ST_06.jpg) |
| S5 | [Church of the Nativity](https://commons.wikimedia.org/wiki/File:Church_of_the_Nativity_%287703592746%29.jpg) | Neil Ward | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) |
| S6 | [Battir](https://commons.wikimedia.org/wiki/File:BattirVillageJan212023.jpg) | Hagai Agmon-Snir | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| S7 | [Khan al-Wakala](https://commons.wikimedia.org/wiki/File:%D8%AE%D8%A7%D9%86_%D8%A7%D9%84%D9%88%D9%83%D8%A7%D9%84%D8%A9_%D9%86%D8%A7%D8%A8%D9%84%D8%B3.jpg) | 2 awatef roumiyeh | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| S8 | [Nablus market](https://commons.wikimedia.org/wiki/File:%D8%B3%D9%88%D9%82_%D9%81%D9%8A_%D9%86%D8%A7%D8%A8%D9%84%D8%B3.jpg) | Moataz1997 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| S9 | [Dome of the Rock](https://commons.wikimedia.org/wiki/File:Jerusalem_DomeoftheRock_J65_%28cropped%29.JPG) | Ludvig14 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| S10 | [Damascus Gate](https://commons.wikimedia.org/wiki/File:Jerusalem_Damaskustor_BW_1.jpg) | Berthold Werner | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| S11 | [Mar Saba](https://commons.wikimedia.org/wiki/File:Palestine-2013-Aerial-Mar_Saba_Monastery.jpg) | Godot13 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| S12 | [Herodium](https://commons.wikimedia.org/wiki/File:Herodium_from_above_2.jpg) | Asaf T. | [Public domain](https://commons.wikimedia.org/wiki/File:Herodium_from_above_2.jpg) |
| S13 | [Sebastia](https://commons.wikimedia.org/wiki/File:Sabastia7856_d55.JPG) | יעקב | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| S14 | [Mount Gerizim](https://commons.wikimedia.org/wiki/File:%D7%A8%D7%9B%D7%A1_%D7%94%D7%A8_%D7%92%D7%A8%D7%99%D7%96%D7%99%D7%9D.jpg) | יאיר דב | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| S15 | [Monastery of the Temptation](https://commons.wikimedia.org/wiki/File:Monastery_of_the_Temptation_%28Jeriho%29.jpg) | Dmitrij Rodionov, DR | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| S16 | [Nabi Musa](https://commons.wikimedia.org/wiki/File:Nabi_Musa_IMG_1931.JPG) | deror_avi | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| S17 | [Palestinian Museum](https://commons.wikimedia.org/wiki/File:The_Palestinian_Museum.jpg) | Dan Palraz | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| S18 | [Ibrahimi Mosque](https://commons.wikimedia.org/wiki/File:Hebron_Cave_of_the_Patriarchs.jpg) | Djampa | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| S19 | [Mount of Olives](https://commons.wikimedia.org/wiki/File:2013-Aerial-Mount_of_Olives.jpg) | Godot13 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| S20 | [Jacob’s Well](https://commons.wikimedia.org/wiki/File:Jacob%27s_Well_in_2013.jpg) | Jeremiah K Garrett | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| cover | [Jerusalem panorama](https://commons.wikimedia.org/wiki/File:Panor%C3%A1mica_de_Jerusal%C3%A9n_desde_el_Monte_de_los_Olivos.jpg) | Bienchido | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
