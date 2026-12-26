"""Join NLSC TOWN_MOI_1120317 administrative polygons to OSM locations."""
import json, struct, sys, zipfile
from pathlib import Path
from collections import defaultdict

folder = Path("public/places")
with zipfile.ZipFile(sys.argv[1]) as z:
    shapes = z.read("TOWN_MOI_1120317.shp")
    rows = z.read("TOWN_MOI_1120317.dbf")
count, header, size = struct.unpack_from("<IHH", rows, 4)
assert (header,size)==(257,95)
offset = 100
bands = defaultdict(list)
districts = defaultdict(list)
for i in range(count):
    start = header+i*size+21
    city = rows[start:start+12].decode().strip()
    area = rows[start+12:start+24].decode().strip()
    districts[city].append(area)
    length = struct.unpack_from(">I",shapes,offset+4)[0]*2
    s = memoryview(shapes)[offset+8:offset+8+length]
    offset += 8+length
    left,bottom,right,top,np,nv = struct.unpack_from("<ddddii",s,4)
    parts = list(struct.unpack_from("<%di"%np,s,44))+[nv]
    points = list(struct.iter_unpack("<dd", s[44+4*np:44+4*np+16*nv]))
    edges = defaultdict(list)
    for a,b in zip(parts,parts[1:]):
        for (x,y),(X,Y) in zip(points[a:b-1],points[a+1:b]):
            if Y==y: continue
            edge = (x,y,Y,(X-x)/(Y-y))
            for k in range(int(min(y,Y)*1000),int(max(y,Y)*1000)+1):
                edges[k].append(edge)
    for k, segments in edges.items():
        bands[k].append((left,right,city,area,segments))

def locate(x,y):
    for lo,hi,c,d,segments in bands[int(y*1000)]:
        if lo<=x<=hi and sum(1 for a,b,B,slope in segments if (b>y)!=(B>y) and x<a+(y-b)*slope)%2:
            return c,d
    return '', ''

def write(path,data):
    path.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
write(folder/'districts.json',districts)
total=0
for path in folder.glob('[0-9]*.json'):
    places=json.loads(path.read_text(encoding="utf8"))
    for p in places:
        city=p["city"].replace("台","臺")
        district=p["district"].replace("台","臺")
        if district not in districts.get(city,[]) and p.get("lat"):
            c,d=locate(p["lng"],p["lat"])
            if c: city,district=c,d
        p["city"],p["district"]=city,district
        if district and city: total+=1
    write(path,places)
print(total,"locations with city and district")
