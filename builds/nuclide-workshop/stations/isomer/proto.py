# Prototype for the isomer station: Weisskopf estimates, hindrance of the four isomers, MC checks.
import numpy as np
from math import pi, log, log10, sqrt
HBARC=197.3269804; ALPHA=1/137.035999084; C=2.99792458e23; MP=938.27208816; R0=1.2
def dfact(n):
    r=1
    while n>1: r*=n; n-=2
    return r
def lam(kind,L,E,A):  # E MeV, s^-1
    R=R0*A**(1/3); pre=2*(L+1)/(L*dfact(2*L+1)**2)*ALPHA*C*(E/HBARC)**(2*L+1)
    if kind=='E': return pre*(3/(L+3))**2*R**(2*L)
    return pre*10*(HBARC/MP)**2*(3/(L+2))**2*R**(2*L-2)
TEX={('E',1):(1.0e14,2/3),('E',2):(7.3e7,4/3),('E',3):(34,2),('E',4):(1.1e-5,8/3),('M',1):(5.6e13,0),('M',2):(3.5e7,2/3),('M',3):(16,4/3),('M',4):(4.5e-6,2)}
w=0
for (k,L),(c,p) in TEX.items():
    for A in (20,60,137,238):
        for E in (0.05,0.5,2):
            r=lam(k,L,E,A)/(c*A**p*E**(2*L+1)); w=max(w,abs(r-1))
    print(k,L, lam(k,L,1,1)/c)
print('gate1 worst rel dev',w)
# gate2
Ig,dIg,Ib,dIb=85.1,0.2,94.7,0.2
r=Ig/Ib; dr=r*sqrt((dIg/Ig)**2+(dIb/Ib)**2); a=1/r-1; da=dr/r**2
print('gate2 alpha derived %.4f +- %.4f vs 0.1124 z=%.2f'%(a,da,(a-0.1124)/da))
# hindrance: (name, A, E keV, kind, L, T1/2 level s, gamma intensity per decay of level)
iso=[('Ba-137m',137,661.657,'M',4,153.12,85.1/94.7),('Tc-99m (142.6 M4)',99,142.63,'M',4,21625.92,0.0222e-2),
     ('Tc-99m (2.17 E3)',99,2.1726,'E',3,21625.92,7.07e-11),('Co-60m',60,58.603,'M',3,628.02,0.0207),('Ba-133m',133,275.925,'M',4,140148,0.177)]
for n,A,E,k,L,T,b in iso:
    Tg=T/b; TW=log(2)/lam(k,L,E/1000,A); print('%-20s T_g=%.3e TW=%.3e logF=%.2f'%(n,Tg,TW,log10(Tg/TW)))
# gate3 MC: 1e5 Ba-137m
rng=np.random.default_rng(1371)
z1=[];z2=[]
for rep in range(200):
    N=100000; tau=153.12/log(2); t=rng.exponential(tau,N); th=t.mean()*log(2); s=th/sqrt(N)
    alpha=0.1124; g=(rng.random(N)<1/(1+alpha)).sum(); ce=N-g
    rr=ce/g; srr=rr*sqrt(1/ce+1/g)
    z1.append((th-153.12)/s); z2.append((rr-alpha)/srr)
    if rep<2: print('gate3 T=%.2f+-%.2f z=%.2f  ce/g=%.4f+-%.4f z=%.2f'%(th,s,(th-153.12)/s,rr,srr,(rr-alpha)/srr))
print('gate3 200 reps: zT mean %.2f sd %.2f; zR mean %.2f sd %.2f'%(np.mean(z1),np.std(z1),np.mean(z2),np.std(z2)))
# gate4 Tc-99m 140.5 per decay
wE3=7.07e-9*(1+1.4e10); wM4=0.0222*(1+40.3); wB=0.0037
tot=wE3+wM4+wB; pE3=wE3/tot; exp140=pE3/(1+0.113)
print('pE3=%.4f expected 140.5 gammas/decay=%.4f (data 0.89+-0.04)'%(pE3,exp140))
N=10**6; k=((rng.random(N)<pE3)&(rng.random(N)<1/1.113)).sum(); print('gate4 MC',k/N,'z',(k/N-exp140)/sqrt(exp140*(1-exp140)/N))
z=[]
for rep in range(200):
    k=((rng.random(N)<pE3)&(rng.random(N)<1/1.113)).sum(); z.append((k/N-exp140)/sqrt(exp140*(1-exp140)/N))
print('gate4 200 reps z mean %.2f sd %.2f'%(np.mean(z),np.std(z)))
