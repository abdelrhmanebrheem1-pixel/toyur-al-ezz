"""يولّد أيقونات PWA محايدة (شعار شفقي مجرد بلا اسم علامة) بألوان الهوية. للتخصيص: عدّل الألوان ثم شغّل: npm run icons"""
from PIL import Image, ImageDraw, ImageFilter
import os
NAVY=(24,36,59); VIOLET=(102,85,232); BRIGHT=(129,114,255); LIME=(184,243,107)
out=os.path.join(os.path.dirname(__file__),'..','public','icons')
def make(size, maskable=False):
    S=size*4; im=Image.new('RGB',(S,S),NAVY)
    d=ImageDraw.Draw(im)
    pad = int(S*0.2) if maskable else int(S*0.1)
    # تدرج بنفسجي قطري
    g=Image.new('RGB',(S,S),NAVY); gp=g.load()
    for y in range(S):
        for x in range(S):
            t=(x+y)/(2*S); gp[x,y]=tuple(int(NAVY[i]*(1-t)+VIOLET[i]*t) for i in range(3))
    im=g; d=ImageDraw.Draw(im)
    cx=S//2; r=int(S*0.5)-pad
    # أقواس شفقية متداخلة
    for i,(col,w) in enumerate([(BRIGHT,0.075),(LIME,0.05)]):
        rr=r-int(i*S*0.14); bb=[cx-rr,cx-rr+int(S*0.1),cx+rr,cx+rr+int(S*0.1)]
        d.arc(bb,200,340,fill=col,width=int(S*w))
    d.ellipse([cx-int(S*0.055),cx-int(S*0.02),cx+int(S*0.055),cx+int(S*0.09)],fill=LIME)
    im=im.resize((size,size),Image.LANCZOS)
    if not maskable:
        m=Image.new('L',(size,size),0); ImageDraw.Draw(m).rounded_rectangle([0,0,size,size],radius=int(size*0.22),fill=255)
        bg=Image.new('RGBA',(size,size),(0,0,0,0)); bg.paste(im,(0,0),m); return bg
    return im
os.makedirs(out,exist_ok=True)
make(192).save(f'{out}/icon-192.png'); make(512).save(f'{out}/icon-512.png'); make(512,True).save(f'{out}/maskable-512.png'); make(180).save(f'{out}/apple-touch-icon.png'); make(32).save(f'{out}/favicon-32.png')
print('icons generated')
