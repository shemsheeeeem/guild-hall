from PIL import Image
# 32x32 pixel-art guild hall: night sky, stone hall with torches, banner, door
P = {
 '.':(0,0,0,0),'k':(20,14,32,255),'b':(38,30,66,255),'B':(58,46,100,255),
 's':(120,120,140,255),'S':(160,160,180,255),'d':(80,80,100,255),
 'r':(190,50,60,255),'R':(130,30,45,255),'g':(255,200,60,255),'G':(255,140,30,255),
 'w':(110,70,40,255),'W':(70,44,28,255),'y':(255,240,150,255),'p':(180,120,255,255),
}
rows = [
"................................",
"................................",
"..............g.................",
".............gyg................",
"..............g....y............",
".....y.........................",
"..........rrrr..................",
"..........rrrrR.................",
"..........rrgrR.................",
"..........rrrrR.................",
"...........rrR..................",
"..S.S.S.S..R....S.S.S.S.........",
]
# simpler: build programmatically
W=32
img=[['.' for _ in range(W)] for _ in range(W)]
def rect(x0,y0,x1,y1,c):
    for y in range(y0,y1+1):
        for x in range(x0,x1+1):
            img[y][x]=c
def px(x,y,c): img[y][x]=c
# rounded night-sky tile
rect(0,0,31,31,'b')
for (x,y) in [(0,0),(31,0),(0,31),(31,31),(1,0),(0,1),(30,0),(31,1),(0,30),(1,31),(31,30),(30,31)]: px(x,y,'.')
# stars
for (x,y) in [(4,4),(26,3),(8,9),(22,7),(28,11),(3,14),(14,3)]: px(x,y,'y')
px(25,5,'p');px(6,6,'p')
# moon
rect(24,6,26,8,'y');px(25,7,'S')
# central tower
rect(12,8,19,26,'s');rect(12,8,13,26,'S');rect(18,8,19,26,'d')
# battlements tower
for x in (11,14,17):
    rect(x,6,x+2 if x<17 else x+3,7,'s')
rect(11,6,12,7,'S');rect(14,6,15,7,'s');rect(17,6,20,7,'s')
# flag
rect(15,2,15,6,'W');rect(16,2,19,3,'r');rect(16,4,18,4,'R')
px(17,3,'g')
# side wings
rect(3,16,10,26,'s');rect(3,16,4,26,'S');rect(9,16,10,26,'d')
rect(21,16,28,26,'s');rect(21,16,22,26,'S');rect(27,16,28,26,'d')
for x in (3,6,9,21,24,27):
    rect(x,14,x+1,15,'s')
# windows
rect(15,11,16,13,'k');px(15,11,'g');px(16,11,'g');px(15,12,'G');px(16,12,'G')
rect(5,19,6,21,'k');rect(5,19,6,20,'g')
rect(25,19,26,21,'k');rect(25,19,26,20,'g')
# big door
rect(14,20,17,26,'W');rect(15,19,16,19,'W');rect(14,21,14,26,'w');px(16,23,'g');px(14,20,'w')
# torches
for x in (11,20):
    px(x,18,'G');px(x,19,'g') if False else None
rect(10,20,10,21,'W') ; rect(21,20,21,21,'W')
px(10,19,'g');px(21,19,'g');px(10,18,'G');px(21,18,'G')
# ground
rect(0,27,31,31,'k')
for x in range(0,32,4): px(x,28,'d')
rect(1,27,30,27,'W');
for x in range(1,31): img[27][x]='W' if x%2 else 'w'
# crossed sword at base
for i in range(6):
    px(11+i,31-1-i//2*0 if False else 29,'S') if False else None
# sword emblem on door lintel
px(15,24,'g')
# tidy corners again
for (x,y) in [(0,31),(31,31),(1,31),(30,31),(0,30),(31,30)]: px(x,y,'.')
out=Image.new('RGBA',(W,W))
for y in range(W):
    for x in range(W):
        out.putpixel((x,y),P[img[y][x]])
big=out.resize((256,256),Image.NEAREST)
big.save('assets/icon.png')
sizes=[16,24,32,48,64,128,256]
big.save('assets/icon.ico',format='ICO',sizes=[(s,s) for s in sizes])
out.resize((512,512),Image.NEAREST).save('assets/icon-preview.png')
