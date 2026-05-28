"""
Parses excel_data.txt (TSV) and computes ATA metrics.
Provides a clean JSON structure for the dashboard frontend.
"""

import os
import re
import json
from typing import Optional

DATA_FILE = os.path.join(os.path.dirname(__file__), "excel_data.txt")

# Map each country to its LG official store column name
COUNTRY_LG_STORE = {
    "KSA": "LG KSA",
    "Turkey": "LG TURKEY",
    "Egypt": "LG EGYPT",
    "South Africa": "LG SOUTH AFRICA",
    "Morocco": "LG MOROCCO",
}

# Map each country to its relevant external retailers
COUNTRY_RETAILERS = {
    "KSA": ["almanea.sa", "blackbox.com.sa", "Extra", "swsg.co"],
    "Turkey": ["Amazon TR", "mediamarkt.com.tr", "nethouse.com.tr", "teknosa.com", "Vatan"],
    "Egypt": ["Amazon EG", "Btech", "cairosales.com", "Carrefour EG"],
    "South Africa": ["Evetech", "hirschs.co.za", "makro.co.za", "premiumairconditioning.co.za", "takealot.com"],
    "Morocco": ["biougnach.ma", "electrobousfiha.com", "electroplanet.ma"],
}

COUNTRY_FLAGS = {
    "KSA": "🇸🇦",
    "Turkey": "🇹🇷",
    "Egypt": "🇪🇬",
    "South Africa": "🇿🇦",
    "Morocco": "🇲🇦",
}

COUNTRY_CURRENCIES = {
    "KSA": "SAR",
    "Turkey": "TRY",
    "Egypt": "EGP",
    "South Africa": "ZAR",
    "Morocco": "MAD",
}


def _parse_price(val: str) -> Optional[float]:
    """Parse a price string to float. Returns None for empty/dash values."""
    if not val or val.strip() in ("-", "", "N/A"):
        return None
    # Remove commas, currency symbols, whitespace
    cleaned = re.sub(r'[^\d.]', '', val.strip())
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def _parse_pct(val: str) -> Optional[float]:
    """Parse a percentage string like '10.0%' to float."""
    if not val or val.strip() in ("-", "", "N/A"):
        return None
    cleaned = val.strip().replace('%', '')
    try:
        return float(cleaned)
    except ValueError:
        return None


def parse_excel_data() -> dict:
    """
    Parse the TSV file and return structured data.
    
    Returns:
        {
            "countries": {
                "Egypt": {
                    "flag": "🇪🇬",
                    "currency": "EGP",
                    "lg_store": "LG EGYPT",
                    "retailers": ["Amazon EG", ...],
                    "categories": ["Air Conditioners", ...],
                    "models": [
                        {
                            "country": "Egypt",
                            "category": "Air Conditioners",
                            "brand": "LG",
                            "mpn": "AB-W18GM1T6",
                            "lg_price": 66900.00,        # LG.com PRICE
                            "lg_dc_price": 60210.00,     # LG.com D/C (discounted)
                            "lg_discount_pct": 10.0,
                            "lowest_price": 55000.00,    # MIN across all retailers' D/C prices
                            "lowest_retailer": "Btech",
                            "ata": 109.47,               # (lg_dc_price / lowest_price) * 100
                            "retailer_prices": {
                                "Btech": {"price": 66900, "dc_price": 60210, "discount_pct": 10.0},
                                ...
                            }
                        },
                        ...
                    ],
                    "summary": {
                        "total_models": 3191,
                        "models_with_price": 527,
                        "avg_ata": 105.3,
                        "ata_above_120": 15,
                        "ata_below_90": 8,
                    }
                },
                ...
            }
        }
    """
    if not os.path.exists(DATA_FILE):
        return {"countries": {}, "error": "excel_data.txt not found"}

    with open(DATA_FILE, "r", encoding="utf-8") as f:
        lines = f.readlines()

    if len(lines) < 3:
        return {"countries": {}, "error": "File too short"}

    # Parse header rows (use rstrip to preserve trailing empty columns)
    retailer_row = lines[0].rstrip('\n').split('\t')
    metric_row = lines[1].rstrip('\n').split('\t')

    # Build retailer column mapping: {retailer_name: {price_col, dc_col, discount_col}}
    retailer_columns = {}
    col = 5  # First retailer starts at column 5 (since Date is added)
    while col < len(retailer_row):
        retailer_name = retailer_row[col].strip()
        if retailer_name and retailer_name not in retailer_columns:
            retailer_columns[retailer_name] = {
                "price_col": col,
                "dc_col": col + 1 if col + 1 < len(retailer_row) else None,
                "discount_col": col + 2 if col + 2 < len(retailer_row) else None,
            }
        col += 3

    # Parse data rows
    countries_data = {}
    all_dates = set()

    for line in lines[2:]:
        cols = line.rstrip('\n').split('\t')
        if len(cols) < 6:
            continue

        date_val = cols[0].strip()
        country = cols[1].strip()
        category = cols[2].strip()
        brand = cols[3].strip()
        mpn = cols[4].strip()

        if date_val:
            all_dates.add(date_val)

        if not country or not mpn:
            continue

        # Initialize country
        if country not in countries_data:
            countries_data[country] = {
                "flag": COUNTRY_FLAGS.get(country, "🏳️"),
                "currency": COUNTRY_CURRENCIES.get(country, ""),
                "lg_store": COUNTRY_LG_STORE.get(country, ""),
                "retailers": COUNTRY_RETAILERS.get(country, []),
                "categories": set(),
                "models": [],
                "_ata_values": [],
            }

        countries_data[country]["categories"].add(category)

        # Get LG official store price
        lg_store_name = COUNTRY_LG_STORE.get(country)
        lg_price = None
        lg_dc_price = None
        lg_discount_pct = None

        if lg_store_name and lg_store_name in retailer_columns:
            rc = retailer_columns[lg_store_name]
            lg_price = _parse_price(cols[rc["price_col"]] if rc["price_col"] < len(cols) else "")
            lg_dc_price = _parse_price(cols[rc["dc_col"]] if rc["dc_col"] and rc["dc_col"] < len(cols) else "")
            lg_discount_pct = _parse_pct(cols[rc["discount_col"]] if rc["discount_col"] and rc["discount_col"] < len(cols) else "")

        # Get all retailer prices
        relevant_retailers = COUNTRY_RETAILERS.get(country, [])
        retailer_prices = {}
        all_prices = []

        for ret_name in relevant_retailers:
            if ret_name in retailer_columns:
                rc = retailer_columns[ret_name]
                r_price = _parse_price(cols[rc["price_col"]] if rc["price_col"] < len(cols) else "")
                r_dc = _parse_price(cols[rc["dc_col"]] if rc["dc_col"] and rc["dc_col"] < len(cols) else "")
                r_disc = _parse_pct(cols[rc["discount_col"]] if rc["discount_col"] and rc["discount_col"] < len(cols) else "")

                if r_price is not None or r_dc is not None:
                    retailer_prices[ret_name] = {
                        "price": r_price,
                        "dc_price": r_dc,
                        "discount_pct": r_disc,
                    }
                    # User explicitly requested to use ONLY D/C for retailer price comparison
                    effective = r_dc
                    if effective is not None:
                        all_prices.append((effective, ret_name))

        # Calculate lowest price and ATA
        lowest_price = None
        lowest_retailer = None
        ata = None

        if all_prices:
            all_prices.sort(key=lambda x: x[0])
            lowest_price = all_prices[0][0]
            lowest_retailer = all_prices[0][1]

        # ATA = (LG D/C price / Lowest retailer price) * 100
        lg_effective = lg_dc_price
        if lg_effective is not None and lowest_price is not None and lowest_price > 0:
            ata = round((lg_effective / lowest_price) * 100, 1)

        model_entry = {
            "date": date_val,
            "country": country,
            "category": category,
            "brand": brand,
            "mpn": mpn,
            "lg_price": lg_price,
            "lg_dc_price": lg_dc_price,
            "lg_discount_pct": lg_discount_pct,
            "lowest_price": lowest_price,
            "lowest_retailer": lowest_retailer,
            "ata": ata,
            "retailer_prices": retailer_prices,
        }

        # Filter out models that are not operated in this country (no price data at all)
        if lg_effective is not None or lowest_price is not None:
            countries_data[country]["models"].append(model_entry)
            if ata is not None:
                countries_data[country]["_ata_values"].append(ata)

    # Compute summaries and convert sets to lists
    for country, data in countries_data.items():
        data["categories"] = sorted(list(data["categories"]))
        ata_vals = data.pop("_ata_values")

        models_with_lg = sum(1 for m in data["models"] if m["lg_price"] is not None or m["lg_dc_price"] is not None)
        models_with_retail = sum(1 for m in data["models"] if m["lowest_price"] is not None)
        models_with_ata = sum(1 for m in data["models"] if m["ata"] is not None)

        data["summary"] = {
            "total_models": len(data["models"]),
            "models_with_lg_price": models_with_lg,
            "models_with_retail_price": models_with_retail,
            "models_with_ata": models_with_ata,
            "avg_ata": round(sum(ata_vals) / len(ata_vals), 1) if ata_vals else None,
            "ata_above_120": sum(1 for a in ata_vals if a >= 120),
            "ata_above_110": sum(1 for a in ata_vals if 110 <= a < 120),
            "ata_normal": sum(1 for a in ata_vals if 90 <= a < 110),
            "ata_below_90": sum(1 for a in ata_vals if a < 90),
            "min_ata": min(ata_vals) if ata_vals else None,
            "max_ata": max(ata_vals) if ata_vals else None,
        }

    sorted_dates = sorted(list(all_dates), reverse=True) if all_dates else ["2026-05-28"]
    
    return {
        "dates": sorted_dates,
        "countries": countries_data
    }


def get_filtered_data(country: str = None, category: str = None, ata_min: float = None, ata_max: float = None, price_only: bool = False, date: str = None) -> dict:
    """Get filtered data for the dashboard."""
    all_data = parse_excel_data()

    if country and country in all_data["countries"]:
        filtered_countries = {country: all_data["countries"][country]}
    else:
        filtered_countries = all_data["countries"]

    result = {}
    
    if not date and all_data["dates"]:
        date = all_data["dates"][0]

    for c_name, c_data in filtered_countries.items():
        models = c_data["models"]
        
        if date:
            models = [m for m in models if m["date"] == date]

        if category:
            models = [m for m in models if m["category"] == category]

        if price_only:
            models = [m for m in models if m["ata"] is not None]

        if ata_min is not None:
            models = [m for m in models if m["ata"] is not None and m["ata"] >= ata_min]

        if ata_max is not None:
            models = [m for m in models if m["ata"] is not None and m["ata"] <= ata_max]

        result[c_name] = {
            **{k: v for k, v in c_data.items() if k != "models"},
            "models": models,
        }
        # Recompute summary for filtered set
        ata_vals = [m["ata"] for m in models if m["ata"] is not None]
        result[c_name]["summary"]["filtered_count"] = len(models)
        result[c_name]["summary"]["filtered_ata_avg"] = round(sum(ata_vals) / len(ata_vals), 1) if ata_vals else None

    return {
        "dates": all_data.get("dates", ["2026-05-28"]),
        "countries": result
    }


if __name__ == "__main__":
    data = parse_excel_data()
    for country, info in data["countries"].items():
        print(f"\n{'='*60}")
        print(f"{info['flag']} {country} ({info['currency']})")
        print(f"  Total models: {info['summary']['total_models']}")
        print(f"  With LG price: {info['summary']['models_with_lg_price']}")
        print(f"  With retail price: {info['summary']['models_with_retail_price']}")
        print(f"  With ATA: {info['summary']['models_with_ata']}")
        print(f"  Avg ATA: {info['summary']['avg_ata']}")
        print(f"  ATA ≥ 120: {info['summary']['ata_above_120']}")
        print(f"  ATA 110-120: {info['summary']['ata_above_110']}")
        print(f"  ATA 90-110: {info['summary']['ata_normal']}")
        print(f"  ATA < 90: {info['summary']['ata_below_90']}")

        # Show top 5 highest ATA
        ata_models = sorted([m for m in info["models"] if m["ata"] is not None], key=lambda x: x["ata"], reverse=True)
        if ata_models:
            print(f"\n  Top 5 highest ATA:")
            for m in ata_models[:5]:
                print(f"    {m['mpn']}: ATA={m['ata']}% | LG={m['lg_dc_price']} | Lowest={m['lowest_price']} ({m['lowest_retailer']})")
