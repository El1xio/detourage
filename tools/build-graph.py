# Fabrique vendor/birefnet-lite-graph.onnx.gz à partir du modèle officiel (à lancer seulement si le modèle change).
# Usage : python build-graph.py model_fp16.onnx image.png sortie.onnx   (pip install onnx onnxruntime pillow)
# Le résultat est comparé à l'original : « écart max » doit rester proche de 0. Compresser ensuite avec gzip -9 -n.
import sys
import onnx, collections, numpy as np, onnxruntime as ort
from onnx import helper, numpy_helper, TensorProto
from onnx.reference import ReferenceEvaluator
ort.set_default_logger_severity(4)
raw=open(sys.argv[1],'rb').read(); m=onnx.load_model_from_string(raw); g=m.graph
so=ort.SessionOptions(); so.log_severity_level=4
rng=np.random.default_rng(0)
from PIL import Image
im=np.asarray(Image.open(sys.argv[2]).convert('RGB').resize((1024,1024)),np.float32)/255
X=((im-[0.485,.456,.406])/[.229,.224,.225]).transpose(2,0,1)[None].astype(np.float32)
# 1. formes réelles (entrée de taille fixe) : chaque Shape devient une constante, + entrées des Concat géants
shapes=[n.output[0] for n in g.node if n.op_type=='Shape']
big=[n for n in g.node if n.op_type=='Concat' and len(n.input)>6]
prod={o:n for n in g.node for o in n.output}
m2=onnx.ModelProto(); m2.CopyFrom(m)
for s in shapes: m2.graph.output.append(helper.make_tensor_value_info(s,TensorProto.INT64,None))
sess=ort.InferenceSession(m2.SerializeToString(),so,providers=['CPUExecutionProvider'])
res=sess.run(None,{'input_image':X}); ref=res[0]; const=dict(zip(shapes,res[1:])); del sess,m2
init={t.name:t for t in g.initializer}
def val(n):
    if n in const: return const[n]
    return numpy_helper.to_array(init[n])
# 2. pliage des noeuds dont toutes les entrées sont constantes
nodes=[]
for n in g.node:
    if n.op_type=='Shape': continue
    if n.op_type=='Constant': const[n.output[0]]=numpy_helper.to_array(n.attribute[0].t); continue
    ins=[i for i in n.input if i]
    if all(i in const or i in init for i in ins) and n.op_type not in('Identity',):
        feeds={i:val(i) for i in ins}
        one=helper.make_model(helper.make_graph([n],'x',[helper.make_tensor_value_info(i,helper.np_dtype_to_tensor_dtype(v.dtype),v.shape) for i,v in feeds.items()],[helper.make_tensor_value_info(o,0,None) for o in n.output]),opset_imports=[helper.make_opsetid('',17)])
        for o,v in zip(n.output,ReferenceEvaluator(one).run(None,feeds)): const[o]=np.asarray(v)
        continue
    nodes.append(n)
# 3. découpe en carreaux : Split x Split x Concat -> Reshape, Transpose, Reshape
by={o:n for n in nodes for o in n.output}
def base(x,P): return P[x]
out=[]
for n in nodes:
    if n.op_type=='Concat' and len(n.input)>6:
        un=[by[i] for i in n.input]; assert all(k.op_type=='Unsqueeze' and list(val(k.input[1]))==[0] for k in un) and n.attribute[0].i==1
        part=[k.input[0] for k in un]; uniq=list({id(by[i]):by[i] for i in part}.values()); W=len(uniq); H=len(uniq[0].output)
        outer=by[uniq[0].input[0]]; src=outer.input[0]
        assert part==[o for k in uniq for o in k.output] and [k.input[0] for k in uniq]==list(outer.output)
        ax=lambda k:{a.name:a.i for a in k.attribute}.get('axis')
        print('carreaux',W,H,'axes',ax(outer),ax(uniq[0]),ax(n),'src',src)
        assert ax(outer)==-1 and all(ax(k)==-2 for k in uniq)
        out.append(('TILE',(src,W,H,n.output[0])))
    else: out.append(n)
# tailles des sources
m3=onnx.ModelProto(); m3.CopyFrom(m)
tiles=[t[1] for t in out if isinstance(t,tuple)]
for src in {t[0] for t in tiles}:
    if src not in [i.name for i in g.input]: m3.graph.output.append(helper.make_tensor_value_info(src,TensorProto.FLOAT16 if src not in() else 1,None))
s3=ort.InferenceSession(m3.SerializeToString(),so,providers=['CPUExecutionProvider']); r=s3.run(None,{'input_image':X}); dims={o.name:v.shape for o,v in zip(s3.get_outputs(),r)}; dims['input_image']=X.shape; del s3,m3,r
fin=[]
for n in out:
    if not isinstance(n,tuple): fin.append(n); continue
    src,W,H,b=n[1]; C,h,w=dims[src]; print('  taille',dims[src])
    const[b+'_a']=np.array([C,H,h//H,W,w//W],np.int64); const[b+'_b']=np.array([1,W*H*C,h//H,w//W],np.int64)
    fin+=[helper.make_node('Reshape',[src,b+'_a'],[b+'_1'],name=b+'_1'),helper.make_node('Transpose',[b+'_1'],[b+'_2'],name=b+'_2',perm=[3,1,0,2,4]),helper.make_node('Reshape',[b+'_2',b+'_b'],[b],name=b+'_3')]
# 3b. convolutions déformables : échantillons lus par rangées de k, sans GatherND ni tableau géant
def deform(b,N):
    f=lambda t,k=0:[n for n in N if n.op_type==t][k]
    pad=f('Pad'); add=f('Add'); mod=f('Mul').output[0]; conv=f('Conv',-1); X=pad.input[0]
    grid=val(add.input[0]); off=next(n for n in N if n.op_type=='Reshape' and n.output[0]==add.input[1]).input[0]
    _,_,K,_,H,Wd=grid.shape; O,C,k,_=init[conv.input[1]].dims; assert k*k==K
    p=int(val(pad.input[1])[2]); Hp,Wp=H+2*p,Wd+2*p; R=[]
    lim=sorted({int(val(n.input[2])) for n in N if n.op_type=='Clip'}); assert lim==sorted({Hp-1,Wp-1})
    def c(name,v): const[b+'/z_'+name]=v; return b+'/z_'+name
    def op(t,ins,name,**a):
        o=b+'/z_'+name; R.append(helper.make_node(t,ins,[o],name=o,**a)); return o
    I=lambda *v:np.array(v,np.int64); fl=lambda v:np.array(v,np.float32)
    R.append(pad)
    src=op('Reshape',[op('Transpose',[pad.output[0]],'xt',perm=[0,2,3,1]),c('xs',I(Hp*Wp,C))],'x')
    pos=op('Add',[op('Reshape',[op('Cast',[off],'of',to=1),c('os',I(K,2,H*Wd))],'or'),op('Reshape',[op('Cast',[add.input[0]],'gf',to=1),c('gs',I(K,2,H*Wd))],'gr')],'pos')
    pos=op('Transpose',[pos],'post',perm=[1,2,0])                                  # [2, HW, K]
    md=op('Transpose',[op('Reshape',[mod,c('ms',I(K,H*Wd))],'mr')],'mt',perm=[1,0]) # [HW, K]
    wt=op('Reshape',[op('Transpose',[conv.input[1]],'wt',perm=[2,3,1,0]),c('ws',I(K,C,O))],'w')
    one=c('one',fl(1)); zero=c('zero',fl(0)); ym=c('ym',fl(Hp-1)); xm=c('xm',fl(Wp-1)); wp=c('wp',fl(Wp)); flat=c('flat',I(-1)); col=c('col',I(-1,1)); acc=None
    ax0,ax1,ax2=c('a0',I(0)),c('a1',I(1)),c('a2',I(2)); i0,i1=c('i0',np.array(0,np.int64)),c('i1',np.array(1,np.int64))
    Y=op('Gather',[pos,i0],'Y',axis=0); Xc=op('Gather',[pos,i1],'X',axis=0)
    rs=c('rs',I(H*Wd,k*C)); ks=c('ks',I(k*C,O))
    for r in range(k):
        q=f'{r}_'; s0,s1=c(q+'s',I(r*k)),c(q+'e',I(r*k+k))
        y=op('Slice',[Y,s0,s1,ax1],q+'y'); x=op('Slice',[Xc,s0,s1,ax1],q+'x'); mm_=op('Cast',[op('Slice',[md,s0,s1,ax1],q+'m')],q+'mf',to=1)
        y0=op('Floor',[y],q+'y0'); x0=op('Floor',[x],q+'x0'); fy=op('Sub',[y,y0],q+'fy'); fx=op('Sub',[x,x0],q+'fx')
        gy=op('Sub',[one,fy],q+'gy'); gx=op('Sub',[one,fx],q+'gx')
        ry=[op('Mul',[op('Clip',[v,zero,ym],q+n+'c'),wp],q+n+'r') for v,n in((y0,'ya'),(op('Add',[y0,one],q+'y1'),'yb'))]
        rx=[op('Clip',[v,zero,xm],q+n+'c') for v,n in((x0,'xa'),(op('Add',[x0,one],q+'x1'),'xb'))]
        tot=None
        for a,(iy,wy) in enumerate(((ry[0],gy),(ry[1],fy))):
            for e,(ix,wx) in enumerate(((rx[0],gx),(rx[1],fx))):
                t=q+f'{a}{e}'
                i=op('Reshape',[op('Cast',[op('Add',[iy,ix],t+'i')],t+'ic',to=6),flat],t+'if')
                w=op('Reshape',[op('Cast',[op('Mul',[op('Mul',[wy,wx],t+'w'),mm_],t+'wm')],t+'wc',to=10),col],t+'wr')
                v=op('Mul',[op('Gather',[src,i],t+'g',axis=0),w],t+'v')
                tot=v if tot is None else op('Add',[tot,v],t+'s')
        y=op('MatMul',[op('Reshape',[tot,rs],q+'rs'),op('Reshape',[op('Slice',[wt,s0,s1,ax0],q+'ws'),ks],q+'wk')],q+'o')
        acc=y if acc is None else op('Add',[acc,y],q+'acc')
    o=op('Reshape',[acc,c('fs',I(1,H,Wd,O))],'fin'); R.append(helper.make_node('Transpose',[o],list(conv.output),name=conv.name,perm=[0,3,1,2]))
    return R
bl={n.name.rsplit('/',1)[0] for n in fin if n.op_type=='GatherND'}; grp={}
for n in fin:
    b=n.name.rsplit('/',1)[0]
    if b in bl: grp.setdefault(b,[]).append(n)
    elif n.name.startswith(tuple(x+'/regular_conv/' for x in bl)): grp.setdefault(n.name.rsplit('/',2)[0],[]).append(n)
fin2=[]
for n in fin:
    b=n.name.rsplit('/',1)[0]; b=b if b in grp else n.name.rsplit('/',2)[0]
    if b in grp and n in grp[b]:
        G=grp[b]
        if n.op_type=='Conv' and G[-2 if G[-1].op_type=='Add' else -1] is n: fin2+=deform(b,[g_ for g_ in G if g_.op_type!='Add' or g_ is not G[-1]])
        elif n is G[-1] or n.op_type in('Conv','Sigmoid') or n is next(x for x in G if x.op_type=='Mul'): fin2.append(n)
    else: fin2.append(n)
fin=[]
for n in fin2:   # la somme déborde en demi-précision sur carte graphique
    if n.op_type!='GlobalAveragePool': fin.append(n); continue
    a,o=n.input[0],n.output[0]
    fin+=[helper.make_node('Cast',[a],[o+'_f'],name=o+'_f',to=1),helper.make_node('GlobalAveragePool',[o+'_f'],[o+'_g'],name=o+'_g'),helper.make_node('Cast',[o+'_g'],[o],name=o+'_h',to=10)]
print('blocs',len(bl))
# 4. noeuds morts, constantes utiles
need={o.name for o in g.output}; live=[]
for n in reversed(fin):
    if any(o in need for o in n.output): live.append(n); need.update(i for i in n.input if i)
live.reverse(); live=[onnx.NodeProto.FromString(n.SerializeToString()) for n in live]
del g.node[:]; g.node.extend(live)
keep=[onnx.TensorProto.FromString(t.SerializeToString()) for t in g.initializer if t.name in need]
keep+= [numpy_helper.from_array(np.ascontiguousarray(v) if v.ndim else v,k) for k,v in const.items() if k in need]
del g.initializer[:]; g.initializer.extend(keep); del g.value_info[:]
print(collections.Counter(n.op_type for n in live)); print('max E/S',max(len(n.input)+len(n.output) for n in live))
test=ort.InferenceSession(m.SerializeToString(),so,providers=['CPUExecutionProvider']).run(None,{'input_image':X})[0]
sg=lambda v:1/(1+np.exp(-v)); print('écart max',np.abs(sg(ref)-sg(test)).max())
# 5. poids externes dans le fichier officiel ; les grosses constantes nouvelles sont signalées
ext=0;inl=0
for t in g.initializer:
    d=t.raw_data
    if len(d)<256: continue
    o=raw.find(d)
    if o<0:
        inl+=len(d)
        if len(d)>100000: print('interne',t.name,len(d),t.dims[:])
        continue
    L=len(d); t.ClearField('raw_data'); t.data_location=TensorProto.EXTERNAL
    for k,v in(('location','weights'),('offset',str(o)),('length',str(L))): e=t.external_data.add(); e.key=k; e.value=v
    ext+=L
s=m.SerializeToString(); open(sys.argv[3],'wb').write(s); import gzip; print('graphe',len(s),'gz',len(gzip.compress(s)),'externes',ext,'internes',inl)
