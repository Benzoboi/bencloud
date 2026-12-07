"""Helyi OMDb mock-szerver a médiakönyvtár API-tesztjéhez (10_mediakonyvtar_teszt.sh).

Az OMDb valós válaszformátumát utánozza (Response/Error mezők, "N/A" értékek,
évadlista), és minden kérést naplóz, hogy a kvóta-optimalizáció (évadonként
egyetlen kérés) számszerűen ellenőrizhető legyen a /_stats végponton.
"""
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 18765
PUBLIC_BASE = sys.argv[2] if len(sys.argv) > 2 else f"http://host.docker.internal:{PORT}"
API_KEY = "teszt-kulcs"

# Érvényes, minimális JPEG (1x1 px) — a borító-gyorsítótárazás teszteléséhez.
JPEG = bytes.fromhex(
    "ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c"
    "140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27"
    "393d38323c2e333432ffc0000b080001000101011100ffc4001f00000105010101010101000000000000"
    "00000102030405060708090a0bffc400b5100002010303020403050504040000017d01020300041105"
    "122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728"
    "292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a"
    "838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7"
    "c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9faffda0008010100003f00"
    "fbd3ffd9"
)

MOVIES = {
    "tt0133093": {"Title": "The Matrix", "Year": "1999", "Genre": "Action, Sci-Fi",
                  "Director": "Lana Wachowski, Lilly Wachowski", "Actors": "Keanu Reeves, Laurence Fishburne",
                  "Runtime": "136 min", "imdbRating": "8.7",
                  "Plot": "When a beautiful stranger leads computer hacker Neo to a forbidding underworld, he discovers the shocking truth."},
    "tt1856101": {"Title": "Blade Runner 2049", "Year": "2017", "Genre": "Action, Drama, Mystery",
                  "Director": "Denis Villeneuve", "Actors": "Harrison Ford, Ryan Gosling",
                  "Runtime": "164 min", "imdbRating": "8.0",
                  "Plot": "Young Blade Runner K's discovery of a long-buried secret leads him to track down former Blade Runner Rick Deckard."},
    "tt0100507": {"Title": "Rocky V", "Year": "1990", "Genre": "Drama, Sport",
                  "Director": "John G. Avildsen", "Actors": "Sylvester Stallone, Talia Shire",
                  "Runtime": "104 min", "imdbRating": "5.4",
                  "Plot": "A lifetime of taking shots has ended Rocky's career."},
}
SERIES = {
    "tt0903747": {"Title": "Breaking Bad", "Year": "2008–2013", "Genre": "Crime, Drama, Thriller",
                  "Director": "N/A", "Actors": "Bryan Cranston, Aaron Paul", "Runtime": "49 min",
                  "imdbRating": "9.5", "Plot": "A chemistry teacher diagnosed with inoperable lung cancer turns to manufacturing methamphetamine."},
}
SEASONS = {
    ("tt0903747", 1): [("1", "Pilot", "2008-01-20", "9.0"), ("2", "Cat's in the Bag...", "2008-01-27", "8.6")],
    ("tt0903747", 2): [("1", "Seven Thirty-Seven", "2009-03-08", "8.7")],
}
BY_TITLE = {("the matrix", "movie"): "tt0133093", ("blade runner 2049", "movie"): "tt1856101",
            ("breaking bad", "series"): "tt0903747"}

STATS = {"total": 0, "by_kind": {}}


def title_payload(imdb_id, data, kind):
    return {**data, "imdbID": imdb_id, "Type": kind, "Response": "True",
            "Poster": f"{PUBLIC_BASE}/poster/{imdb_id}.jpg"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        sys.stdout.write("[mock] " + (fmt % args) + "\n")
        sys.stdout.flush()

    def send_json(self, body, status=200):
        raw = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def count(self, kind):
        STATS["total"] += 1
        STATS["by_kind"][kind] = STATS["by_kind"].get(kind, 0) + 1

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/_stats":
            return self.send_json(STATS)
        if url.path == "/_shutdown":
            # A tesztszkript a futás végén így állítja le (platformfüggetlenül, kill nélkül).
            self.send_json({"ok": True})
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
        if url.path == "/_reset":
            STATS["total"] = 0
            STATS["by_kind"] = {}
            return self.send_json(STATS)
        if url.path.startswith("/poster/"):
            self.count("poster")
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(JPEG)))
            self.end_headers()
            self.wfile.write(JPEG)
            return

        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        if q.get("apikey") != API_KEY:
            return self.send_json({"Response": "False", "Error": "Invalid API key!"}, 401)

        if "s" in q:
            self.count("search")
            needle = q["s"].lower()
            pool = MOVIES if q.get("type") == "movie" else SERIES
            hits = [{"imdbID": i, "Title": d["Title"], "Year": d["Year"], "Type": q.get("type"),
                     "Poster": f"{PUBLIC_BASE}/poster/{i}.jpg"}
                    for i, d in pool.items() if needle.split()[0] in d["Title"].lower()]
            if not hits:
                return self.send_json({"Response": "False", "Error": "Movie not found!"})
            return self.send_json({"Search": hits, "totalResults": str(len(hits)), "Response": "True"})

        if "i" in q and "Season" in q and "Episode" in q:
            self.count("episode")
            return self.send_json({"Title": "Részletes epizód", "Response": "True", "imdbID": "tt9999999",
                                   "Plot": f"Mock leírás: S{q['Season']}E{q['Episode']}.", "Year": "2008",
                                   "Genre": "N/A", "imdbRating": "N/A", "Poster": "N/A"})
        if "i" in q and "Season" in q:
            self.count("season")
            eps = SEASONS.get((q["i"], int(q["Season"])))
            if eps is None:
                return self.send_json({"Response": "False", "Error": "Series or season not found!"})
            return self.send_json({"Title": SERIES[q["i"]]["Title"], "Season": q["Season"], "Response": "True",
                                   "Episodes": [{"Episode": e, "Title": t, "Released": r, "imdbRating": ra,
                                                 "imdbID": "tt0"} for e, t, r, ra in eps]})
        if "i" in q:
            self.count("by_id")
            if q["i"] in MOVIES:
                return self.send_json(title_payload(q["i"], MOVIES[q["i"]], "movie"))
            if q["i"] in SERIES:
                return self.send_json(title_payload(q["i"], SERIES[q["i"]], "series"))
            return self.send_json({"Response": "False", "Error": "Incorrect IMDb ID."})
        if "t" in q:
            self.count("by_title")
            imdb_id = BY_TITLE.get((q["t"].lower(), q.get("type")))
            if imdb_id is None:
                return self.send_json({"Response": "False", "Error": "Movie not found!"})
            pool = MOVIES if q.get("type") == "movie" else SERIES
            return self.send_json(title_payload(imdb_id, pool[imdb_id], q.get("type")))

        return self.send_json({"Response": "False", "Error": "Something went wrong."})


if __name__ == "__main__":
    print(f"[mock] OMDb mock fut: 0.0.0.0:{PORT}, publikus alap: {PUBLIC_BASE}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
