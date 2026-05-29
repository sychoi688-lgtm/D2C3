"""
Simple server: reads excel_data.txt and serves the price dashboard.
No scraping, no database — just data parsing + static frontend.
"""
import os
import json
from http.server import HTTPServer, SimpleHTTPRequestHandler
import data_parser

PORT = int(os.environ.get("PORT", 8000))
FRONTEND_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend")

# Pre-parse data once at startup
print("Parsing excel_data.txt...")
CACHED_DATA = data_parser.parse_excel_data()
for c, d in CACHED_DATA["countries"].items():
    print(f"  {c}: {d['summary']['models_with_ata']} models with ATA")
print("Done.\n")


class DashboardHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=FRONTEND_DIR, **kwargs)

    def do_GET(self):
        if self.path == "/" or self.path == "/price-dashboard":
            self.path = "/price_dashboard.html"
            return super().do_GET()
        elif self.path.startswith("/api/excel-data"):
            from urllib.parse import urlparse, parse_qs
            import copy
            
            query = parse_qs(urlparse(self.path).query)
            req_date = query.get('date', [None])[0]
            
            if not req_date and CACHED_DATA["dates"]:
                req_date = CACHED_DATA["dates"][0]
                
            filtered_data = copy.deepcopy(CACHED_DATA)
            for c_name, c_data in filtered_data["countries"].items():
                models = [m for m in c_data["models"] if m.get("date") == req_date]
                c_data["models"] = models
                
                models_with_lg = sum(1 for m in models if m.get("lg_price") is not None or m.get("lg_dc_price") is not None)
                models_with_retail = sum(1 for m in models if m.get("lowest_price") is not None)
                models_with_ata = sum(1 for m in models if m.get("ata") is not None)
                ata_vals = [m["ata"] for m in models if m.get("ata") is not None]
                
                c_data["summary"] = {
                    "total_models": len(models),
                    "models_with_lg_price": models_with_lg,
                    "models_with_retail_price": models_with_retail,
                    "models_with_ata": models_with_ata,
                    "avg_ata": round(sum(ata_vals)/len(ata_vals), 1) if ata_vals else None,
                    "ata_above_120": sum(1 for a in ata_vals if a >= 120),
                    "ata_above_110": sum(1 for a in ata_vals if 110 <= a < 120),
                    "ata_normal": sum(1 for a in ata_vals if 90 <= a < 110),
                    "ata_below_90": sum(1 for a in ata_vals if a < 90),
                    "min_ata": min(ata_vals) if ata_vals else None,
                    "max_ata": max(ata_vals) if ata_vals else None,
                }

            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps(filtered_data, ensure_ascii=False).encode("utf-8"))
            return
        elif self.path.startswith("/api/export-excel"):
            from urllib.parse import urlparse, parse_qs
            import pandas as pd
            import io
            from datetime import datetime

            query = parse_qs(urlparse(self.path).query)
            req_country = query.get('country', [None])[0]
            req_date = query.get('date', [None])[0]
            
            if not req_country or req_country not in CACHED_DATA["countries"]:
                self.send_response(400)
                self.end_headers()
                self.wfile.write(b"Missing or invalid country")
                return

            c_data = CACHED_DATA["countries"][req_country]
            models = c_data["models"]
            
            if req_date:
                models = [m for m in models if m.get("date") == req_date]
            
            rows = []
            for m in models:
                row = {
                    "Date": m.get("date", ""),
                    "Country": m["country"],
                    "Category": m["category"],
                    "Brand": m["brand"],
                    "MPN": m["mpn"],
                    "LG Price": m["lg_price"],
                    "LG D/C Price": m["lg_dc_price"],
                    "ATA %": m["ata"],
                    "Lowest Price": m["lowest_price"],
                    "Lowest Retailer": m["lowest_retailer"],
                }
                for r in c_data.get("retailers", []):
                    rp = m["retailer_prices"].get(r, {})
                    row[f"{r} Price"] = rp.get("price")
                    row[f"{r} D/C"] = rp.get("dc_price")
                rows.append(row)
                
            df = pd.DataFrame(rows)
            output = io.BytesIO()
            with pd.ExcelWriter(output, engine='openpyxl') as writer:
                df.to_excel(writer, index=False, sheet_name='Price Data')
                
            output.seek(0)
            
            filename = f"price_data_{req_country}_{datetime.now().strftime('%Y%m%d_%H%M')}.xlsx"
            
            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            self.send_header("Content-Disposition", f"attachment; filename=\"{filename}\"")
            self.end_headers()
            self.wfile.write(output.read())
            return
        else:
            return super().do_GET()


if __name__ == "__main__":
    server = HTTPServer(("0.0.0.0", PORT), DashboardHandler)
    print(f"Dashboard running at http://localhost:{PORT}")
    server.serve_forever()
