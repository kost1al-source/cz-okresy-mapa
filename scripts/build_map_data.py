import json
import math
from pathlib import Path

ROOT = Path(r"C:\Users\babak\.gemini\antigravity\scratch\cz-okresy-mapa")
INPUT_PATH = ROOT / "data" / "okresy.json"
OUTPUT_PATH = ROOT / "data" / "okresy-svg.json"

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


def main():
    with open(INPUT_PATH, encoding="utf-8") as f:
        data = json.load(f)

    features = data["features"]
    cos_lat = math.cos(math.radians(49.8))

    # First pass: find bounding box in projected coordinates
    min_x = float("inf")
    max_x = float("-inf")
    min_y = float("inf")
    max_y = float("-inf")

    def proj(lon, lat):
        return lon * cos_lat, -lat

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
                    x, y = proj(lon, lat)
                    min_x = min(min_x, x)
                    max_x = max(max_x, x)
                    min_y = min(min_y, y)
                    max_y = max(max_y, y)

    width = 1200.0
    height = 700.0
    pad = 24.0
    scale = min((width - 2 * pad) / (max_x - min_x), (height - 2 * pad) / (max_y - min_y))
    x_offset = (width - (max_x - min_x) * scale) / 2.0
    y_offset = (height - (max_y - min_y) * scale) / 2.0

    def to_svg(lon, lat):
        x, y = proj(lon, lat)
        sx = (x - min_x) * scale + x_offset
        sy = (y - min_y) * scale + y_offset
        return round(sx, 1), round(sy, 1)

    out_okresy = []
    for feat in features:
        name = feat["name"]
        fid = feat.get("id", "")
        nuts3 = fid[:5]
        kraj = KRAJ_BY_NUTS3.get(nuts3, "")

        path_parts = []
        best_area = -1.0
        best_centroid = (0.0, 0.0)
        total_area = 0.0

        for poly in iter_rings(feat["geometry"]):
            for r_idx, ring in enumerate(poly):
                svg_pts = [to_svg(lon, lat) for lon, lat in ring]
                # Simplify
                simplified = rdp(svg_pts, 0.65)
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

        # Manual subtle label nudges for enclaves/ring-shaped districts
        cx, cy = round(best_centroid[0], 1), round(best_centroid[1], 1)
        if name == "Brno-venkov":
            cy += 18.0
        elif name == "Plzeň-sever":
            cy -= 10.0
        elif name == "Plzeň-jih":
            cy += 10.0
        elif name == "Praha-východ":
            cx += 10.0
        elif name == "Praha-západ":
            cx -= 10.0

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
                "d": "".join(path_parts),
            }
        )

    out_okresy.sort(key=lambda o: o["name"])
    payload = {
        "viewBox": f"0 0 {int(width)} {int(height)}",
        "count": len(out_okresy),
        "okresy": out_okresy,
    }

    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))

    print(f"Generated {OUTPUT_PATH} with {len(out_okresy)} okresy, size={OUTPUT_PATH.stat().st_size} bytes")


if __name__ == "__main__":
    main()
