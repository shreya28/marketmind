"""Load OpenStreetMap data for a district or the whole state.

python -m scripts.fetch_osm tamil-nadu --snapshot   # all 38 districts from the saved snapshots, no network
python -m scripts.fetch_osm madurai                 # one district, fresh from Overpass
"""

import sys

from app.core.db import session_factory
from app.pipelines.base import execute
from app.services import bootstrap

if __name__ == "__main__":
    slug = sys.argv[1] if len(sys.argv) > 1 else "tamil-nadu"
    live = "--snapshot" not in sys.argv
    with session_factory()() as db:
        bootstrap.run(db)
    run_id = execute("osm_businesses", triggered_by="cli", params={"region": slug, "live": live})
    print(f"pipeline run {run_id} finished")
