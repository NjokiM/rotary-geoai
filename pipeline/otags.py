"""Parse ogr other_tags hstore: "k"=>"v","k2"=>"v2" -> dict."""
import re

# field text: "k1"=>"v1","k2"=>"v2 with, comma"  (inner quotes escaped as \")
_PAIR = re.compile(r'"([^"]+)"=>"((?:[^"\\]|\\.)*)"')


def other_tags(p):
    out = {}
    raw = p.get("other_tags") or ""
    for m in _PAIR.finditer(raw):
        k = m.group(1).replace('\\"', '"')
        v = m.group(2).replace('\\"', '"').replace("\\\\", "\\")
        out[k] = v
    return out


if __name__ == "__main__":
    t = '"addr:housenumber"=>"Ngong Rd, Nairobi","brand"=>"Carrefour","shop"=>"supermarket"'
    print(other_tags({"other_tags": t}))
    assert other_tags({"other_tags": t})["shop"] == "supermarket"
    print("ok")
