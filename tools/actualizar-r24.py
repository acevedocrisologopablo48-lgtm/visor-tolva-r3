import importlib,json,struct,sys
from pathlib import Path
root=Path(sys.argv[1]).resolve()
repo=root.parents[1]/'visor-tolva-r3'
sys.path.insert(0,str(repo/'tools'))
ex=importlib.import_module('exportar-mecanica')
base=ex.base_exporter
target=repo/'public/assets/model/tolva-r23.glb'
raw=target.read_bytes()
size=struct.unpack_from('<I',raw,12)[0]
d=json.loads(raw[20:20+size])
binary=raw[28+size:]
model=base.File()
model.doc['materials']=d['materials']
model.materials={m['name']:i for i,m in enumerate(d['materials'])}
for node in d['nodes']:
 if node['extras']['module'] in [6,18,27,41,42,44,53]:continue
 prim=d['meshes'][node['mesh']]['primitives'][0]
 def copy(ref):
  acc=d['accessors'][ref].copy()
  view=d['bufferViews'][acc['bufferView']].copy()
  start=view['byteOffset']
  view['byteOffset']=len(model.binary)
  model.binary.extend(binary[start:start+view['byteLength']])
  acc['bufferView']=len(model.doc['bufferViews'])
  model.doc['bufferViews'].append(view)
  model.doc['accessors'].append(acc)
  return len(model.doc['accessors'])-1
 prim['attributes']={k:copy(v) for k,v in prim['attributes'].items()}
 prim['indices']=copy(prim['indices'])
 node['mesh']=len(model.doc['meshes'])
 model.doc['meshes'].append(dict(primitives=[prim]))
 model.doc['scenes'][0]['nodes'].append(len(model.doc['nodes']))
 model.doc['nodes'].append(node)

# Sustituir sólo los subconjuntos modificados en R24 por su STEP nuevo.
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_SOLID
import csv
folder=root/'CAD/STEP_modulos'
modes={6:'moving',18:'moving'}
labels={6:'Hoja',18:'Brazos y respaldos',27:'Guardas',41:'Torre',42:'Cubiertas',44:'Suspensión del freno',53:'Fijaciones'}
finishes={6:'hoja',18:'transmision',27:'resguardo',41:'bastidor',42:'resguardo',44:'transmision',53:'herrajes'}
with (root/'CAD/R24_Native.tsv').open(encoding='utf-8-sig') as stream:
 rows={int(r[0][4:7]):r for r in csv.reader(stream,delimiter='\t')}
for n in labels:
 path=next(folder.glob(f'R24_{n:03d}*.step'))
 if n==53:
  shape=base.read_step(path)
  cursor=TopExp_Explorer(shape,TopAbs_SOLID)
  sets={True:[],False:[]}
  for code in rows[n][14].split(','):
   assert cursor.More()
   sets[code.startswith(('MG-31A','MG-GA','MG-CIB','MG-CSB'))].append(cursor.Current())
   cursor.Next()
  assert not cursor.More()
  for cover,parts in sets.items():
   for p in parts:BRepMesh_IncrementalMesh(p,.5,False,.42,True)
   model.add('Tornillos de las cubiertas' if cover else 'Fijaciones del accionamiento','fixed',*base.geometry(parts),'herrajes',module=53,side=1,cover=cover)
  continue
 for section,side,vertices,tris in base.meshes(path,.45,18 if n==44 else n):
  if n>=41 and n!=44:side=1
  model.add(labels[n]+{-1:' I',1:' D',0:''}[side],modes.get(n,'fixed'),vertices,tris,finishes[n],module=n,side=side)
assert len(model.doc['nodes'])==len(d['nodes'])+1
model.write(target.with_name('tolva-r24.glb'))
