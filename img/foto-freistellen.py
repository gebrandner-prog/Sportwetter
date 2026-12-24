import sys, numpy as np
from PIL import Image, ImageFilter, ImageDraw
im=Image.open(sys.argv[1]).convert('RGB'); W,H=im.size; k=W/768
a=np.asarray(im).astype(float); r,g,b=a[...,0],a[...,1],a[...,2]
blau=(b>r+38)&(b>g+12)
# je Spalte: Himmel reicht von oben bis zum ersten längeren nicht-blauen Stück (Wolken oben ignoriert)
grat=np.zeros(W)
for x in range(W):
    y=int(340*k); n=0; stop=int(560*k)
    while y<stop:
        n=0 if blau[y,x] else n+1
        if n>=int(9*k): break
        y+=1
    grat[x]=y-n+1
# rechts sitzt eine Wolke direkt am Grat: dort Gratlinie begrenzen
print('Grat',[int(grat[int(i*k)]/k) for i in range(0,768,32)],'rechts',[int(grat[int(i*k)]/k) for i in range(700,768,6)])
for x in range(int(734*k),W): grat[x]=max(grat[x],(531+(x/k-734)*.35)*k)
yy=np.arange(H)[:,None]
alpha=np.clip((yy-grat[None,:]+0.5)/1.5,0,1)
# blauen Saum am Grat entfärben
saum=(yy-grat[None,:]<5*k)&(yy>=grat[None,:]-2)
grau=(r+g+b)/3
for c in range(3): a[...,c]=np.where(saum&(b>r+10),grau*0.95,a[...,c])
o,u=int(364*k),int(905*k)
# Seefläche als Umriss; helles Gras darin bleibt Gras
P=[(0,428),(60,422),(140,408),(250,392),(330,374),(420,342),(480,322),(560,306),(640,302),(768,302),(768,318),(735,343),(680,347),(620,357),(590,368),(582,395),(596,412),(560,435),(500,448),(470,468),(470,492),(415,506),(335,500),(310,545),(150,545),(100,488),(40,482),(0,478)]
m=Image.new('L',(W,H),0); ImageDraw.Draw(m).polygon([(x*k,(y+364)*k) for x,y in P],fill=255)
gras=(r>b+22)&(lum0:=0.3*r+0.59*g+0.11*b).__gt__(48)
see=np.asarray(Image.fromarray(((np.asarray(m)>0)&~gras).astype('uint8')*255).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(1*k))).astype(float)/255
# gespiegelter Himmel wird durchsichtig, damit auch der See die Himmelsfarbe des Tages zeigt
sp=(np.clip((b-r-14)/28,0,1)*see); sp=np.asarray(Image.fromarray((sp*255).astype('uint8')).filter(ImageFilter.GaussianBlur(.8*k))).astype(float)/255
for c,v in enumerate((14,26,34)): a[...,c]=a[...,c]*(1-sp)+v*sp
alpha=alpha*(1-.55*sp)
def speichere(arr,al,name):
    out=np.dstack([arr,al*255])[o:u].clip(0,255).astype('uint8'); i=Image.fromarray(out,'RGBA'); i.save(name,'WEBP',quality=82,method=6,alpha_quality=90); return i
s1=speichere(a,alpha,'img/hausberg.webp')
# Schneefassung: helle, kühle Töne mit der Licht-/Schattenzeichnung des Fotos
lum=(0.3*r+0.59*g+0.11*b)
L=Image.fromarray(lum.clip(0,255).astype('uint8'))
lok=np.asarray(L.filter(ImageFilter.GaussianBlur(14*k))).astype(float)
det=(lum-lok)
hell=np.clip(206+0.17*(lok-110)+0.62*det,70,250)
schnee=np.dstack([hell*0.965,hell*0.985,np.minimum(hell*1.02,255)])
w=see
deck=np.clip((lum-24)/42,0.25,1)*0.94   # Wald und Felsspalten bleiben dunkler
sa=alpha*deck*(1-w)
s2=speichere(schnee,sa,'img/hausberg-schnee.webp')
bg=Image.new('RGBA',(s1.width*2,s1.height),(82,108,122,255)); bg.alpha_composite(s1,(0,0)); bg.alpha_composite(s1,(s1.width,0)); bg.alpha_composite(s2,(s1.width,0)); bg.convert('RGB').save(sys.argv[2])
print(s1.size)
