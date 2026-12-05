import csv
import json
import math
from pathlib import Path

ROOT = Path(r"C:\Users\babak\.gemini\antigravity\scratch\cz-okresy-mapa")
INPUT_PATH = ROOT / "data" / "okresy.json"
BORDER_PATH = ROOT / "data" / "czech_republic.json"
CITIES_CSV_PATH = ROOT / "data" / "souradnice.csv"
OUTPUT_JSON_PATH = ROOT / "data" / "okresy-svg.json"
OUTPUT_JS_PATH = ROOT / "data" / "okresy-svg.js"

KRAJ_BY_NUTS3 = {
    "CZ010": "Hlavní město Praha",
    "CZ020": "Středočeský kraj",
    "CZ031": "Jihočeský kraj",
    "CZ032": "Plzeňský kraj",
    "CZ041": "Karlovarský kraj",
    "CZ042": "Ústecký kraj",
    "CZ051": "Liberecký kraj",
    "CZ052": "Královéhradecký kraj",
    "CZ053": "Pardubický kraj",
    "CZ063": "Kraj Vysočina",
    "CZ064": "Jihomoravský kraj",
    "CZ071": "Olomoucký kraj",
    "CZ072": "Zlínský kraj",
    "CZ080": "Moravskoslezský kraj",
}

CITY_OVERRIDES = {
    "Brno-město": "Brno",
    "Plzeň-město": "Plzeň",
    "Ostrava-město": "Ostrava",
}

EXCLUDED_CITY_DISTRICTS = {
    "Praha-východ",
    "Praha-západ",
    "Brno-venkov",
    "Plzeň-jih",
    "Plzeň-sever",
}

CITY_COORDS_FALLBACK = {
    "České Budějovice": (48.9745, 14.4743),
    "Plzeň": (49.7384, 13.3736),
    "Děčín": (50.7821, 14.2148),
    "Ústí nad Labem": (50.6607, 14.0323),
    "Hradec Králové": (50.2092, 15.8328),
    "Zlín": (49.2265, 17.6672),
    "Prostějov": (49.4719, 17.1118),
    "Frýdek-Místek": (49.6819, 18.3673),
    "Karviná": (49.8540, 18.5417),
    "Přerov": (49.4554, 17.4509),
}


def lon_lat_to_mercator(lon: float, lat: float):
    nx = (lon + 180.0) / 360.0
    lat_rad = math.radians(lat)
    ny = (1.0 - math.log(math.tan(lat_rad) + 1.0 / math.cos(lat_rad)) / math.pi) / 2.0
    return nx, ny


def perp_distance(pt, line_start, line_end):
    x, y = pt
    x1, y1 = line_start
    x2, y2 = line_end
    dx = x2 - x1
    dy = y2 - y1
    if dx == 0 and dy == 0:
        return math.hypot(x - x1, y - y1)
    t = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    proj_x = x1 + t * dx
    proj_y = y1 + t * dy
    return math.hypot(x - proj_x, y - proj_y)


def rdp(points, epsilon):
    if len(points) <= 2:
        return points
    dmax = 0.0
    index = 0
    end = len(points) - 1
    for i in range(1, end):
        d = perp_distance(points[i], points[0], points[end])
        if d > dmax:
            index = i
            dmax = d
    if dmax > epsilon:
        left = rdp(points[: index + 1], epsilon)
        right = rdp(points[index:], epsilon)
        return left[:-1] + right
    return [points[0], points[end]]


def polygon_area_and_centroid(ring):
    if len(ring) < 3:
        return 0.0, ring[0] if ring else (0.0, 0.0)
    area2 = 0.0
    cx = 0.0
    cy = 0.0
    for i in range(len(ring) - 1):
        x0, y0 = ring[i]
        x1, y1 = ring[i + 1]
        cross = x0 * y1 - x1 * y0
        area2 += cross
        cx += (x0 + x1) * cross
        cy += (y0 + y1) * cross
    if abs(area2) < 1e-9:
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        return 0.0, (sum(xs) / len(xs), sum(ys) / len(ys))
    area = area2 * 0.5
    cx /= 3.0 * area2
    cy /= 3.0 * area2
    return abs(area), (cx, cy)


def load_city_coords():
    by_lau1_and_name = {}
    by_name = {}
    with open(CITIES_CSV_PATH, encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            obec = row["Obec"].strip()
            lau1 = row["Kód okresu"].strip()
            lat = float(row["Latitude"])
            lon = float(row["Longitude"])
            by_lau1_and_name[(lau1, obec)] = (lat, lon)
            if obec not in by_name:
                by_name[obec] = (lat, lon)
    return by_lau1_and_name, by_name


def main():
    with open(INPUT_PATH, encoding="utf-8") as f:
        data = json.load(f)

    by_lau1_and_name, by_name = load_city_coords()
    features = data["features"]

    min_nx = float("inf")
    max_nx = float("-inf")
    min_ny = float("inf")
    max_ny = float("-inf")

    def iter_rings(geom):
        gtype = geom["type"]
        coords = geom["coordinates"]
        if gtype == "Polygon":
            yield coords
        elif gtype == "MultiPolygon":
            for poly in coords:
                yield poly

    for feat in features:
        for poly in iter_rings(feat["geometry"]):
            for ring in poly:
                for lon, lat in ring:
                    nx, ny = lon_lat_to_mercator(lon, lat)
                    min_nx = min(min_nx, nx)
                    max_nx = max(max_nx, nx)
                    min_ny = min(min_ny, ny)
                    max_ny = max(max_ny, ny)

    width = 1200.0
    height = 700.0
    pad = 24.0
    scale = min((width - 2 * pad) / (max_nx - min_nx), (height - 2 * pad) / (max_ny - min_ny))
    x_offset = (width - (max_nx - min_nx) * scale) / 2.0
    y_offset = (height - (max_ny - min_ny) * scale) / 2.0

    def to_svg(lon, lat):
        nx, ny = lon_lat_to_mercator(lon, lat)
        sx = (nx - min_nx) * scale + x_offset
        sy = (ny - min_ny) * scale + y_offset
        return round(sx, 1), round(sy, 1)

    out_okresy = []
    missing_cities = []

    for feat in features:
        raw_name = feat["name"]
        name = "Praha" if "Prahy" in raw_name else raw_name
        fid = feat.get("id", "")
        nuts3 = fid[:5]
        lau1 = fid[:6]
        kraj = KRAJ_BY_NUTS3.get(nuts3, "")

        path_parts = []
        best_area = -1.0
        best_centroid = (0.0, 0.0)
        total_area = 0.0

        for poly in iter_rings(feat["geometry"]):
            for r_idx, ring in enumerate(poly):
                svg_pts = [to_svg(lon, lat) for lon, lat in ring]
                simplified = rdp(svg_pts, 0.35)
                if len(simplified) < 3:
                    continue
                if simplified[0] != simplified[-1]:
                    simplified.append(simplified[0])
                area, centroid = polygon_area_and_centroid(simplified)
                if r_idx == 0:
                    total_area += area
                    if area > best_area:
                        best_area = area
                        best_centroid = centroid
                else:
                    total_area -= area

                coords_str = " ".join(
                    f"{'M' if i == 0 else 'L'}{pt[0]},{pt[1]}"
                    for i, pt in enumerate(simplified[:-1])
                )
                path_parts.append(coords_str + "Z")

        cx, cy = round(best_centroid[0], 1), round(best_centroid[1], 1)
        if name == "Brno-venkov":
            cy += 18.0
        elif name == "Plzeň-sever":
            cy -= 10.0
        elif name == "Plzeň-jih":
            cy += 10.0
        elif name == "Praha-východ":
            cx = 486.0
        elif name == "Praha-západ":
            cx -= 10.0
        elif name == "Ostrava-město":
            cx = 1054.0
            cy = 355.0
        elif name == "Karviná":
            cx = 1110.0
            cy = 342.0

        city_obj = None
        if name not in EXCLUDED_CITY_DISTRICTS:
            city_name = CITY_OVERRIDES.get(name, name)
            latlon = (
                by_lau1_and_name.get((lau1, city_name))
                or by_name.get(city_name)
                or CITY_COORDS_FALLBACK.get(city_name)
            )
            if latlon:
                clat, clon = latlon
                csx, csy = to_svg(clon, clat)
                city_obj = {
                    "name": city_name,
                    "lat": round(clat, 5),
                    "lon": round(clon, 5),
                    "x": csx,
                    "y": csy,
                }
            else:
                missing_cities.append((name, city_name, lau1))

        out_okresy.append(
            {
                "id": fid,
                "code": feat.get("nationalCode", ""),
                "name": name,
                "kraj": kraj,
                "nuts3": nuts3,
                "cx": round(cx, 1),
                "cy": round(cy, 1),
                "area": round(max(total_area, 1.0), 1),
                "city": city_obj,
                "d": "".join(path_parts),
            }
        )

    if missing_cities:
        print("WARNING missing cities:", missing_cities)

    border_parts = []
    if BORDER_PATH.exists():
        with open(BORDER_PATH, encoding="utf-8") as bf:
            bdata = json.load(bf)
        b_features = bdata.get("features", [bdata] if bdata.get("type") == "Feature" else [])
        for bfeat in b_features:
            geom = bfeat.get("geometry", bfeat)
            for poly in iter_rings(geom):
                for ring in poly:
                    svg_pts = [to_svg(lon, lat) for lon, lat in ring]
                    simplified = rdp(svg_pts, 0.35)
                    if len(simplified) < 3:
                        continue
                    if simplified[0] != simplified[-1]:
                        simplified.append(simplified[0])
                    coords_str = " ".join(
                        f"{'M' if i == 0 else 'L'}{pt[0]},{pt[1]}"
                        for i, pt in enumerate(simplified[:-1])
                    )
                    border_parts.append(coords_str + "Z")

    out_okresy.sort(key=lambda o: o["name"])
    payload = {
        "viewBox": f"0 0 {int(width)} {int(height)}",
        "count": len(out_okresy),
        "borderPath": "".join(border_parts),
        "mercator": {
            "minNx": min_nx,
            "minNy": min_ny,
            "scale": scale,
            "xOffset": x_offset,
            "yOffset": y_offset,
        },
        "okresy": out_okresy,
    }

    txt = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    OUTPUT_JSON_PATH.write_text(txt, encoding="utf-8")
    OUTPUT_JS_PATH.write_text(f"window.OKRESY_MAP_DATA = {txt};\n", encoding="utf-8")
    print(f"Generated {OUTPUT_JS_PATH} with {len(out_okresy)} okresy, missing={len(missing_cities)}, size={len(txt)}")


if __name__ == "__main__":
    main()
