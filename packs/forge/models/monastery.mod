# Models of the monastery props (format in packs/forge/models.mjs). x is the width (W), y is up (H), z is the
# depth (D), meters, origin at the center of the base; the front faces +z and the back (-z) goes against the wall.
# Each model is built to the size of its prop (W, H, D): repeats depend on the size, they are not stretched.
# Generic shapes of their kind; nothing copied from any game.

# -- furniture --

# plank bed with a pallet and a blanket; the head against the wall
model bed size=0.9,0.6,2
var bed pallet=#8a7a52|#7a6c4a|#948258 blanket=plaster|#5a4434|#4a4a3c
piece bed shape=box at=(i%2*2-1)*(W/2-0.05),0,(floor(i/2)*2-1)*(D/2-0.06) size=0.08,0.35,0.08 mat=boards n=4
piece bed shape=box at=0,0.25,0.02 size=W-0.04,0.1,D-0.08 mat=boards
piece bed shape=box at=0,0.35,0.06 size=W-0.14,0.13,D-0.25 mat=$pallet
piece bed shape=box at=0,0,-D/2+0.04 size=W,H,0.08 mat=boards
piece bed shape=box at=0,0.48,D*0.15 size=W-0.1,0.04,D*0.5 mat=$blanket

# long trestle table: more trestles the longer it is
model table size=2,0.8,0.9
piece table shape=box at=0,H-0.08,0 size=W,0.08,D mat=boards
piece table shape=box at=-W/2+0.3+i*(W-0.6)/(n-1),0,0 size=0.08,H-0.08,D-0.2 mat=boards n=max(2,round(W/1.8)+1)
piece table shape=box at=0,0.15,0 size=W-0.6,0.06,0.08 mat=boards

# table overturned on its side: the top standing behind, the legs toward the front
model overturned_table size=2,0.8,0.77
piece overturned_table shape=box at=0,0,-D/2+0.03 size=W,H,0.06 mat=boards
piece overturned_table shape=box at=(i%2*2-1)*(W/2-0.12),0.06+floor(i/2)*(H-0.2),0.03 size=0.08,0.08,D-0.06 mat=boards n=4

# long bench
model bench size=2,0.45,0.4
piece bench shape=box at=0,H-0.07,0 size=W,0.07,D mat=boards
piece bench shape=box at=-W/2+0.2+i*(W-0.4)/(n-1),0,0 size=0.07,H-0.07,D-0.06 mat=boards n=max(2,round(W/1.5)+1)

# chair with a low back; the back against the wall
model chair size=0.4,0.5,0.4
piece chair shape=box at=(i%2*2-1)*(W/2-0.03),0,(floor(i/2)*2-1)*(D/2-0.03) size=0.04,0.28,0.04 mat=boards n=4
piece chair shape=box at=0,0.28,0 size=W,0.04,D mat=boards
piece chair shape=box at=0,0.32,-D/2+0.02 size=W,H-0.32,0.04 mat=boards
piece chair shape=box at=0,0.4,-D/2+0.02 size=W-0.08,0.05,0.05 mat=#4a3626

# long copyist's desk with a low shelf and inkwells
model desk size=0.8,1,5
piece desk shape=box at=0,H-0.05,0 size=W,0.05,D mat=boards
piece desk shape=box at=0,0,-D/2+0.2+i*(D-0.4)/(n-1) size=W-0.1,H-0.05,0.08 mat=boards n=max(2,round(D/1.5)+1)
piece desk shape=box at=0,0.3,0 size=W-0.2,0.04,D-0.5 mat=boards
piece desk shape=cylinder at=W/2-0.12,H,-D/2+0.5+i*(D-1)/(n-1) r=0.04 h=0.02 sides=6 mat=#1e1a18 n=max(2,round(D/1.2))

# stone altar with its tabernacle in the middle (the candle goes on top, at the top of the prop)
model altar size=2,1.6,1
piece altar shape=box at=0,0,0 size=W-0.1,0.95,D-0.1 mat=ashlar
piece altar shape=box at=0,0.95,0 size=W,0.1,D mat=flagstones
piece altar shape=box at=0,1.05,-D/2+0.2 size=W*0.8,0.18,0.3 mat=ashlar
piece altar shape=box at=0,1.05,0 size=0.4,H-1.05,0.4 mat=ashlar
piece altar shape=box at=0,0,D/2-0.1 size=W*0.9,0.12,0.2 mat=flagstones

# -- fire --

# kitchen hearth against the wall: base, jambs, lintel, embers and logs
model hearth size=3,1.2,1.5
piece hearth shape=box at=0,0,0 size=W,0.3,D mat=ashlar
piece hearth shape=box at=0,0,-D/2+0.15 size=W,H,0.3 mat=brick
piece hearth shape=box at=(i*2-1)*(W/2-0.15),0,0.1 size=0.3,H,D-0.2 mat=ashlar n=2
piece hearth shape=box at=0,H-0.25,0.1 size=W,0.25,D-0.2 mat=ashlar
piece hearth shape=box at=0,0.3,0 size=W-0.9,0.05,D-0.7 mat=#3a1a0e
piece hearth shape=tube at=0,0.38,0 from=-0.5,0,random(-0.15,0.15) a=0.5,0,random(-0.15,0.15) r=0.07 mat=boards n=3

# tripod brazier: iron bowl with coals at the very top (the light goes on top)
model brazier size=0.75,1.3,0.75
piece brazier shape=tube from=cos(i*120)*(W/2-0.05),0,sin(i*120)*(D/2-0.05) a=cos(i*120)*0.12,H-0.35,sin(i*120)*0.12 r=0.025 sides=4 mat=#2c2a28 n=3
piece brazier shape=cylinder at=0,H-0.36,0 r=0.18 r2=1.9 h=0.3 sides=10 mat=#2c2a28
piece brazier shape=cylinder at=0,H-0.07,0 r=0.31 h=0.07 sides=10 mat=#6a2a10

# iron pot on three short legs
model pot size=0.45,0.45,0.45
piece pot shape=box at=cos(i*120)*0.13,0,sin(i*120)*0.13 size=0.04,0.06,0.04 mat=#2a2622 n=3
piece pot shape=sphere at=0,0.04,0 r=W/2,(H-0.12)/2,D/2 mat=#2a2622
piece pot shape=cylinder at=0,H-0.07,0 r=W*0.36 h=0.07 sides=10 mat=#2a2622

# -- storage and stables --

# plank crate with corner pieces and a hoop
model box size=0.6,0.6,0.6
piece box shape=box at=0,0,0 size=W-0.04,H,D-0.04 mat=boards
piece box shape=box at=(i%2*2-1)*(W/2-0.03),0,(floor(i/2)*2-1)*(D/2-0.03) size=0.06,H,0.06 mat=#4a3626 n=4
piece box shape=box at=0,H*0.45,0 size=W,0.06,D mat=#4a3626

# lying sack, tied at one end
model sack size=0.6,0.5,0.9
var sack c=#9a8a66|#8a7a58|#a09070
piece sack shape=sphere at=0,0,-0.05 r=W/2,H/2,D/2-0.05 sides=8 mat=$c
piece sack shape=tube from=0,H*0.45,D/2-0.15 a=0,H*0.5,D/2 r=0.07 sides=6 mat=$c

# woodshed against the wall: logs in rows between two posts
model firewood size=1.9,1.3,0.9
var firewood rows=floor(H/0.19) depth=max(2,round(D/0.2))
piece firewood shape=box at=(i*2-1)*(W/2-0.04),0,0 size=0.08,H,0.08 mat=boards n=2
piece firewood shape=tube at=0,floor(i/depth)*0.19+0.095,-D/2+0.09+(i%depth)*(D-0.18)/(depth-1) from=-W/2+0.1+random(0,0.08),0,0 a=W/2-0.1-random(0,0.08),0,0 r=0.09 sides=6 mat=boards n=rows*depth

# stall against the wall: two partitions, a manger at the back and straw
model stable size=3,1.4,2.5
piece stable shape=box at=(i*2-1)*(W/2-0.04),0,0 size=0.08,H,D mat=boards n=2
piece stable shape=box at=(i*2-1)*(W/2-0.04),0,D/2-0.06 size=0.12,H,0.12 mat=#4a3626 n=2
piece stable shape=box at=0,0,-D/2+0.3 size=W-0.2,0.6,0.5 mat=boards
piece stable shape=box at=0,0.55,-D/2+0.3 size=W-0.4,0.05,0.35 mat=#a08a48
piece stable shape=box at=0,0,0.25 size=W-0.2,0.06,D-0.6 mat=#a08a48

# blankets folded in a pile
model blanket size=1.5,0.3,1
piece blanket shape=box at=random(-0.04,0.04),i*H/3,random(-0.03,0.03) size=W*0.92,H/3-0.01,D*0.92 mat=plaster|#5a4434|#4a4a3c|#6a5a40 n=3

# loose boards leaning against the wall
model boards size=1.4,1.6,0.15
piece boards shape=box at=-W/2+W/(2*n)+i*W/n,0,D/2-0.025 size=W/n-0.03,random(H*0.88,H*0.98),0.05 rot=-3.6,0,0 mat=boards n=5

# stone well with a small roof and a winch
model well size=1.75,2.4,1.55
piece well shape=cylinder at=0,0,0 r=0.72,0.64 h=0.8 sides=10 mat=rubble
piece well shape=cylinder at=0,0.8,0 r=0.58,0.5 h=0.01 sides=10 mat=#141a1c
piece well shape=box at=(i*2-1)*(W/2-0.06),0,0 size=0.12,2.05,0.12 mat=boards n=2
piece well shape=tube from=-W/2+0.12,1.75,0 a=W/2-0.12,1.75,0 r=0.07 sides=6 mat=boards
piece well shape=profile at=0,1.95,0 pts=-D/2,0;D/2,0;0,H-1.95 length=W mat=tile
piece well shape=tube from=0.1,1.75,0 a=0.1,1.1,0 r=0.015 sides=4 mat=#8a7a52
piece well shape=cylinder at=0.1,0.95,0 r=0.12 r2=1.2 h=0.18 sides=8 mat=boards

# -- wreckage --

# cart overturned on its side: the bed standing behind, the sides toward the front, a fallen wheel and the shafts
model overturned_cart size=2.6,1.2,0.9
piece overturned_cart shape=box at=-0.1,0,-D/2+0.04 size=2.1,1.15,0.08 mat=boards
piece overturned_cart shape=box at=-0.1,i*1.07,-D/2+0.24 size=2.1,0.08,0.4 mat=boards n=2
piece overturned_cart shape=box at=-1.11+i*2.02,0,-D/2+0.24 size=0.08,1.15,0.4 mat=boards n=2
piece overturned_cart shape=ring at=0.4,0,0.3 r=0.42 g=0.08 width=0.08 sides=12 rot=0,90,0 mat=boards
piece overturned_cart shape=tube from=0.4+cos(i*45)*0.36,0.42+sin(i*45)*0.36,0.3 a=0.4-cos(i*45)*0.36,0.42-sin(i*45)*0.36,0.3 r=0.025 sides=4 mat=boards n=4
piece overturned_cart shape=tube from=0.95,0.3+i*0.5,-0.2 a=W/2-0.05,0.2+i*0.5,0 r=0.05 sides=6 mat=boards n=2

# door torn off, thrown on the floor: boards, bars and iron hinges
model door_torn_off size=1.4,0.15,2.2
piece door_torn_off shape=box at=-W/2+W/10+i*W/5,0,random(-0.05,0.05) size=W/5-0.02,0.07,D-random(0.1,0.25) mat=boards n=5
piece door_torn_off shape=box at=0,0.07,(i-1)*D*0.35 size=W*0.95,0.06,0.12 mat=boards n=3
piece door_torn_off shape=box at=-W/2+0.3,0.13,(i*2-1)*D*0.35 size=0.55,0.015,0.06 mat=#2c2a28 n=2

# bar broken in two
model broken_bar size=1.8,0.2,0.2
piece broken_bar shape=box at=-W/4-0.03,0,0 size=W/2-0.06,H,D*0.9 mat=boards
piece broken_bar shape=box at=W/4+0.02,0,random(-0.02,0.02) size=W/2-0.08,H*0.85,D*0.85 mat=boards
piece broken_bar shape=ramp at=-0.03,0,0 size=0.08,H,D*0.5 mat=boards

# splinter: a broken piece of board
model splinter size=0.6,0.06,0.12
piece splinter shape=prism pts=-W/2,0;-W/4,-D/2;W/2,-D/8;W/4,D/2 h=H mat=boards

# drag trail: three dark stains on the floor
model drag_mark size=1.2,0.02,0.35
piece drag_mark shape=box at=random(-0.02,0.02)*W,0,-D/2+D/6+i*D/3 size=W*random(0.85,0.95),H,D/5 mat=#2a1e16 n=3

# -- extension (2026-12-03): hostel, watchtower, forge, cellar, chapel, library, graveyard, catacombs --

# hostel cot: the plank bed, lower
model cot size=0.9,0.5,2
piece cot shape=ref model=bed size=W,H,D

# straw pallet on the floor with its blanket
model pallet size=0.9,0.3,2
piece pallet shape=box at=0,0,0 size=W,H*0.7,D mat=#8a7a52
piece pallet shape=box at=0,H*0.7,D*0.15 size=W*0.9,H*0.3,D*0.6 mat=#5a4434

# bundle of arrows lying down, with the feathers together at one end
model arrow_sheaf size=0.4,0.15,0.9
piece arrow_sheaf shape=tube at=-W/2+0.05+(i%4)*(W-0.1)/3,0.03+floor(i/4)*0.07,0 from=0,0,-D/2 a=0,0,D/2-0.15 r=0.015 sides=4 mat=boards n=8
piece arrow_sheaf shape=box at=0,0,D/2-0.08 size=W,H,0.16 mat=#c8bea0

# forge hearth against the wall: brick bench with its hearth of coals on top (the light goes on top)
model smithy size=1.6,1,1.2
piece smithy shape=box at=0,0,0 size=W,H-0.1,D mat=brick
piece smithy shape=box at=0,H-0.1,-D/2+0.1 size=W,0.1,0.2 mat=brick
piece smithy shape=box at=0,H-0.1,0.1 size=W-0.4,0.06,D-0.5 mat=#6a2a10

# anvil on its stump
model anvil size=0.8,0.8,0.4
piece anvil shape=cylinder at=0,0,0 r=D/2 h=H-0.25 sides=8 mat=boards
piece anvil shape=box at=0,H-0.25,0 size=W*0.45,0.15,D*0.6 mat=#2c2a28
piece anvil shape=box at=0,H-0.1,0 size=W,0.1,D*0.7 mat=#2c2a28

# tool board against the wall: handles hanging and their iron heads
model tools size=1.4,1.6,0.2
piece tools shape=box at=0,0,-D/2+0.03 size=W,H,0.06 mat=boards
piece tools shape=box at=-W/2+0.25+i*(W-0.5)/(n-1),0.5,-D/2+0.1 size=0.04,H-0.75,0.04 mat=boards n=4
piece tools shape=box at=-W/2+0.25+i*(W-0.5)/(n-1),H-0.3,0.03 size=0.14,0.1,D-0.06 mat=#2c2a28 n=4

# upright cask with two hoops
model barrel size=1,1.2,1
piece barrel shape=cylinder at=0,0,0 r=W/2-0.03 h=H sides=10 mat=boards
piece barrel shape=cylinder at=0,0.15+i*(H-0.35),0 r=W/2 h=0.05 sides=10 mat=#2c2a28 n=2

# two-pole stretcher on trestles
model stretcher size=2,0.5,0.7
piece stretcher shape=box at=(i%2*2-1)*(W/2-0.3),0,(floor(i/2)*2-1)*(D/2-0.05) size=0.06,H-0.06,0.06 mat=boards n=4
piece stretcher shape=box at=0,H-0.06,(i*2-1)*(D/2-0.03) size=W,0.06,0.06 mat=boards n=2
piece stretcher shape=box at=0,H-0.05,0 size=W-0.4,0.03,D-0.1 mat=#9a8a66

# bookshelf against the wall
model shelf size=1.8,2.2,0.5
piece shelf shape=box at=(i*2-1)*(W/2-0.03),0,0 size=0.06,H,D mat=boards n=2
piece shelf shape=box at=0,0,-D/2+0.02 size=W,H,0.04 mat=boards
piece shelf shape=box at=0,i*(H-0.04)/(n-1),0 size=W-0.12,0.04,D-0.04 mat=boards n=5
piece shelf shape=box at=random(-0.1,0.1),0.04+i*(H-0.04)/4,0.02 size=W-0.4,0.3,D-0.15 mat=#5a2a1a|#3a3020|#4a2e22 n=4

# long reading lectern: tilted board on feet
model lectern size=0.6,1.2,3
piece lectern shape=box at=0,0,-D/2+0.2+i*(D-0.4)/(n-1) size=W-0.1,H-0.1,0.08 mat=boards n=max(2,round(D/1.5)+1)
piece lectern shape=box at=0,H-0.1,0 size=W,0.1,D mat=boards

# stone gravestone on its plinth
model gravestone size=0.6,0.9,0.2
piece gravestone shape=box at=0,0,0 size=W,0.1,D mat=ashlar
piece gravestone shape=box at=0,0.1,0 size=W-0.08,H-0.2,D-0.04 mat=ashlar
piece gravestone shape=box at=0,H-0.1,0 size=W-0.25,0.1,D-0.04 mat=ashlar

# open grave: the earth at the sides and the dark hole
model grave size=1,0.1,2.2
piece grave shape=box at=(i*2-1)*(W/2-0.15),0,0 size=0.3,H,D mat=earth n=2
piece grave shape=box at=0,0,0 size=W-0.6,0.02,D-0.3 mat=#1a1410

# stone niches against the wall, with bones inside
model niche size=2,1.8,0.6
piece niche shape=box at=0,0,-D/2+0.05 size=W,H,0.1 mat=ashlar
piece niche shape=box at=(i*2-1)*(W/2-0.1),0,0 size=0.2,H,D mat=ashlar n=2
piece niche shape=box at=0,i*(H-0.1)/(n-1),0 size=W-0.4,0.1,D mat=ashlar n=3
piece niche shape=box at=random(-0.3,0.3),0.1+i*(H-0.1)/2,0.05 size=0.5,0.12,0.25 mat=#c8bea0 n=2

# loose bones and a skull
model bones size=0.6,0.2,0.6
piece bones shape=tube from=-W/2+0.03,0.03,random(-0.2,0.1) a=W/2-0.03,0.03,random(-0.2,0.1) r=0.03 sides=4 mat=#c8bea0 n=3
piece bones shape=tube from=random(-0.15,0.15),0.03,-D/2+0.03 a=random(-0.15,0.15),0.03,D/2-0.03 r=0.03 sides=4 mat=#c8bea0
piece bones shape=sphere at=0.1,0,0.15 r=0.1,0.1,0.11 mat=#c8bea0
