import json, math, sys
import numpy as np
d=json.load(open(sys.argv[1]))
N=len(d['z'])
idx={(d['z'][i],d['n'][i]):i for i in range(N)}
KE=1.439964548  # e^2/4pi eps0, MeV fm
HBARC=197.3269804
U=931494.10242 # keV per u
ME_HE=None
def me(z,n):
  i=idx.get((z,n)); return None if i is None else d['me'][i]
def qa(z,n):
  p,dd,he=me(z,n),me(z-2,n-2),me(2,2)
  if None in (p,dd,he): return None
  return p-dd-he
def mass_keV(z,n):  # nuclear-ish atomic mass in keV (atomic; fine for reduced mass)
  return (z+n)*U+me(z,n)
R0=float(sys.argv[2]) if len(sys.argv)>2 else 1.2
V0=float(sys.argv[3]) if len(sys.argv)>3 else 35.0
FMODE=sys.argv[4] if len(sys.argv)>4 else 'well'
def gamow(zd,ad,Q,mu):  # Q MeV, mu MeV
  R=R0*(ad**(1/3)+4**(1/3)); b=2*zd*KE/Q; x=R/b
  k=math.sqrt(2*mu*Q)/HBARC
  G=2*k*b*(math.acos(math.sqrt(x))-math.sqrt(x*(1-x)))
  return G,R,b
def gnum(zd,ad,Q,mu,n=20000):
  R=R0*(ad**(1/3)+4**(1/3)); b=2*zd*KE/Q
  t=np.linspace(0,1,n+1); r=b-(b-R)*t**2
  f=2*(b-R)*t*np.sqrt(np.maximum(2*zd*KE/r-Q,0))
  w=np.ones(n+1); w[1:-1:2]=4; w[2:-1:2]=2
  I=(1/n/3)*np.sum(w*f)
  return 2*math.sqrt(2*mu)/HBARC*I
rows=[]
worst=0
for i in range(N):
  ms=d['modes'][i]; br=None; has=False
  for m,b in ms:
    if m=='A': br=b; has=True
  if not has: continue
  z,n=d['z'][i],d['n'][i]
  q=qa(z,n)
  if q is None or q<=0: continue
  zd,ad=z-2,z+n-4
  mu=(mass_keV(2,2)*mass_keV(zd,n-2))/(mass_keV(2,2)+mass_keV(zd,n-2))/1000
  Q=q/1000
  G,R,b=gamow(zd,ad,Q,mu)
  Gn=gnum(zd,ad,Q,mu)
  worst=max(worst,abs(Gn-G)/G)
  if abs(Gn-G)/G>1e-11: print('W',d['sym'][i],z+n,'Q',Q,'x',R/b,'G',G,abs(Gn-G)/G)
  if FMODE=='well': v=math.sqrt(2*(Q+V0)/mu)*299792458e15  # fm/s
  else: v=math.sqrt(2*Q/mu)*299792458e15
  nu=v/(2*R)
  lam=nu*math.exp(-G); tp=math.log(2)/lam
  hl=d['hl'][i]; txt=d['hlText'][i]
  ok = hl is not None and hl>0 and br is not None and br>0 and not d['sys'][i] and not d['sys'][idx[(zd,n-2)]] and txt[:1].isdigit()
  meas = math.log10(hl/(br/100)) if ok else None
  rows.append(dict(z=z,n=n,a=z+n,sym=d['sym'][i],Q=Q,zd=zd,x=zd/math.sqrt(Q),pred=math.log10(tp),meas=meas,G=G,nu=nu,ee=(z%2==0 and n%2==0),txt=txt,br=br))
print('emitters with A mode & Q>0:',len(rows),'worst rel',worst)
m=[r for r in rows if r['meas'] is not None]
ee=[r for r in m if r['ee'] and r['br'] is not None and r['br']>=50]
res=np.array([r['pred']-r['meas'] for r in ee])
print('n measured',len(m),'ee',len(ee),'rms',np.sqrt(np.mean(res**2)),'bias',res.mean(), 'max',np.abs(res).max())
P=np.array([r['pred'] for r in ee]); M=np.array([r['meas'] for r in ee])
sl=np.polyfit(P,M,1); print('slope meas vs pred',sl, 'corr',np.corrcoef(P,M)[0,1])
allres=np.array([r['pred']-r['meas'] for r in m]); print('all rms',np.sqrt(np.mean(allres**2)))
for nm in [(92,146),(84,128),(90,142),(88,138),(84,126),(52,52)]:
  for r in rows:
    if (r['z'],r['n'])==nm: print(r['sym'],r['a'],'Q',r['Q'],'G',round(r['G'],3),'nu %.3e'%r['nu'],'pred',round(r['pred'],3),'meas',r['meas'])
# span
lo=min(m,key=lambda r:r['meas']); hi=max(m,key=lambda r:r['meas'])
print('span',hi['meas']-lo['meas'],lo['sym'],lo['a'],lo['meas'],hi['sym'],hi['a'],hi['meas'])
# GN per Z fits (ee)
from collections import defaultdict
byz=defaultdict(list)
for r in ee: byz[r['z']].append(r)
rs=[]
for z,L in sorted(byz.items()):
  if len(L)<5: continue
  x=np.array([r['x'] for r in L]); y=np.array([r['meas'] for r in L])
  c=np.corrcoef(x,y)[0,1]; s=np.polyfit(x,y,1)
  rs.append((z,len(L),c,s[0],s[1]))
for t in rs: print('Z',t[0],'n',t[1],'r %.5f'%t[2],'slope %.3f int %.2f'%(t[3],t[4]))
print('lines',len(rs),'min r',min(t[2] for t in rs))
print('--- outliers ee |res|>2')
for r in sorted(ee,key=lambda r:-abs(r['pred']-r['meas']))[:25]: print(r['sym'],r['a'],'Q %.3f'%r['Q'],'br',r['br'],r['txt'],'pred %.2f meas %.2f'%(r['pred'],r['meas']))
