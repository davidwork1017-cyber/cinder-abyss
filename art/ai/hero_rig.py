# AI 主角试验（ai3d-hero，不上线）：A 字站姿的整身源网格 → 对主角标准骨架 → 权重（UniRig 自动蒙皮 + 按区域纠正，或纯按区域的渐变权重）
# → 减面（高 / 低两档）→ 一角一色 → 游戏端 cParse 读得懂的带蒙皮 GLB（art/ai/glbw.py 写，逐字节确定）。
# 无头 Blender（只用它的减面和最近点查询）：
#   blender -b --factory-startup --python-exit-code 1 --python art/ai/hero_rig.py -- --spec art/ai/hero/<候选>.json --out <目录> [--src <model.glb>] [--weights <model_rigged.glb>] [--mode hybrid|band]
# 产物（<目录>/）：hero_<候选>_<mode>_hi.glb（高档，≤ spec.tris.hi 三角形）、hero_<候选>_<mode>_lo.glb（低档）、<候选>-skeleton.txt（源坐标的拟合骨架，给 UniRig）、
#   build.json（三角形数、每根骨骼的顶点数、各步参数、源 / 权重 / 产物的 sha256）。
# 步骤：
#   load     源 GLB → 顶点 / 三角形 / 颜色来源（反照率贴图 + 每角 UV，或者 COLOR_0）；
#   fit      art/ai/hero_fit.py：缩放到 1.90 m、对齐，量出 53 根骨骼在 A 字站姿下的枢轴；导出的骨架就是这组枢轴（运行时 cPose 再摆到游戏的静止姿态）；
#   regions  每个（焊接后的）源顶点的区域：头 / 躯干各段 / 手臂各段 / 手掌 / 四指三节 / 拇指 / 腿各段 / 后摆；
#   weights  band：纯按区域，关节两侧按到关节的距离 smoothstep 渐变；hybrid：UniRig 的权重为主，主导骨和区域对不上的改成区域骨，只留区域相邻的骨骼；
#            两种都再套固定的覆盖：头（含头发）全给 Head、颈根一圈和 neck_01 渐变；手掌全给 hand；四指 = 一只连指手套，三节给 middle_01..03
#            （节与节之间窄带渐变，运行时卷成拳头）；拇指给 thumb_01..03；后摆左右两片各给 thigh，上沿和 pelvis 渐变；
#   decimate 焊接后整身减面（Blender Decimate · Collapse）到高 / 低两档；减面后的顶点按源网格上的最近点取区域和权重（重心插值）；
#   colour   每个角在源网格上取 15 个点的平均色（源姿态，和减面后的拓扑无关），轻调明暗（lift / gain / sat）；
#   export   art/ai/glbw.py：骨架只带平移；每顶点最多 4 根骨骼、量化到 1/255 后补差额，和正好 1。
import hashlib
import json
import math
import os
import sys

AI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AI)
sys.dont_write_bytecode = True

import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

import glbw  # noqa: E402
import hero_fit as hf  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(AI))
YW = np.array([0.2126, 0.7152, 0.0722])


def s2l(x):
    x = np.asarray(x, dtype=np.float64)
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def l2s(x):
    x = np.clip(np.asarray(x, dtype=np.float64), 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def sha256(path):
    with open(path, 'rb') as fh:
        return hashlib.sha256(fh.read()).hexdigest()


# ---------------------------------------------------------------- load
def load(path):
    """源 GLB → dict(V, F, kind='tex'|'vc', UV 每角 (m,3,2), img 线性 / C 每顶点线性)。网格节点不许带变换（先确认坐标）"""
    js, bin_, acc = glbw.read(path)
    V, F, UV, C = [], [], [], []
    base = 0
    for nd in js['nodes']:
        if 'mesh' not in nd:
            continue
        if any(k in nd for k in ('matrix', 'rotation', 'scale', 'translation')):
            raise RuntimeError('源 GLB 的网格节点带变换，先确认坐标再处理')
        for pr in js['meshes'][nd['mesh']]['primitives']:
            at = pr['attributes']
            p = acc(at['POSITION']).astype(np.float64)
            V.append(p)
            F.append(acc(pr['indices']).astype(np.int64).reshape(-1, 3) + base)
            if 'TEXCOORD_0' in at:
                UV.append(acc(at['TEXCOORD_0']).astype(np.float64))
            if 'COLOR_0' in at:
                C.append(acc(at['COLOR_0'], norm=True)[:, :3].astype(np.float64))
            base += len(p)
    V, F = np.concatenate(V), np.concatenate(F)
    mats = js.get('materials') or []
    tex = mats and 'baseColorTexture' in mats[0].get('pbrMetallicRoughness', {})
    if tex and len(UV) and len(np.concatenate(UV)) == len(V):
        mat = mats[0]['pbrMetallicRoughness']
        im = js['images'][js['textures'][mat['baseColorTexture']['index']]['source']]
        bv = js['bufferViews'][im['bufferView']]
        data = bin_[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        tmp = os.path.join(bpy.app.tempdir or '/tmp', 'ai_hero_src' + ('.jpg' if 'jpeg' in im.get('mimeType', '') else '.png'))
        with open(tmp, 'wb') as fh:
            fh.write(data)
        bim = bpy.data.images.load(tmp)
        w, h = bim.size
        px = np.empty(w * h * 4, dtype=np.float32)
        bim.pixels.foreach_get(px)
        srgb = px.reshape(h, w, 4)[::-1, :, :3].astype(np.float64)
        bpy.data.images.remove(bim)
        fac = np.array(mat.get('baseColorFactor', [1, 1, 1, 1])[:3])
        return dict(V=V, F=F, kind='tex', UV=np.concatenate(UV)[F], img=s2l(srgb) * fac)
    if len(C) and len(np.concatenate(C)) == len(V):
        return dict(V=V, F=F, kind='vc', C=np.concatenate(C))
    raise RuntimeError('源 GLB 既没有反照率贴图也没有 COLOR_0')


def load_weights(path, f, shape_fn=None):
    """自动蒙皮的权重 GLB（源网格自己的坐标，骨骼名是主角骨架的子集）→ (顶点（游戏坐标）, 三角形, 每个顶点 {骨骼: 权重})"""
    js, bin_, acc = glbw.read(path)
    pr = js['meshes'][0]['primitives'][0]
    V = acc(pr['attributes']['POSITION']).astype(np.float64)
    F = acc(pr['indices']).astype(np.int64).reshape(-1, 3)
    J = acc(pr['attributes']['JOINTS_0']).astype(np.int64)
    Wt = acc(pr['attributes']['WEIGHTS_0'], norm=True).astype(np.float64)
    names = [js['nodes'][j]['name'] for j in js['skins'][0]['joints']]
    bad = sorted(set(names) - RBN)
    if bad:
        raise RuntimeError('权重 GLB 的骨骼不在这套骨架里：' + ','.join(bad))
    if shape_fn is not None:
        V = shape_fn(V)
    G = V * f['scale'] + f['offset']
    ws = []
    for j, w in zip(J, Wt):
        d = {}
        for jj, ww in zip(j, w):
            if ww > 0:
                d[names[jj]] = d.get(names[jj], 0.0) + float(ww)
        ws.append(d)
    return G, F, ws


# ---------------------------------------------------------------- regions + band weights (on the dense welded source, game metres)
# 骨骼集合（spec.rig，缺省 hero）：run() 开头设好。区域渐变先按主角的 53 根算，再并到这套骨骼上（collapse）
RB = hf.BONES
RBN = set(hf.NAMES)
ALIAS = {}
STRICT = set()


def set_rig(spec):
    global RB, RBN, ALIAS, STRICT
    # weights.strict：自动蒙皮的主导骨落在这几根上、又不是这个区域自己的骨骼时，改用区域渐变（UniRig 把锁骨 / 颈椎分得不对称、管得太宽时用）
    STRICT = set(spec.get('weights', {}).get('strict', []))
    rig = spec.get('rig', 'hero')
    RB = hf.rig_bones(rig)
    RBN = {n for n, _ in RB}
    # 游魂的手只有拇指和食指：连指手套那三节（middle_0k）并到食指；其余不在集合里的骨骼沿父骨骼往上并
    ALIAS = {'%s_0%d_%s' % (f, k, sd): 'index_0%d_%s' % (k, sd) for f in ('middle', 'ring', 'pinky') for k in (1, 2, 3) for sd in 'lr'} if rig == 'husk' else {}


def collapse_name(n):
    n = ALIAS.get(n, n)
    while n not in RBN:
        n = hf.PARENT[n]
    return n


def collapse(w):
    out = {}
    for k, v in w.items():
        c = collapse_name(k)
        out[c] = out.get(c, 0.0) + v
    return out


def smooth(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def _blend(d, band):
    """d：到关节的有符号距离（父 → 子为正）；返回子骨骼的权重 0–1"""
    return smooth(d / band + 0.5)


def _rule_hit(rules, p, a):
    """spec.regions.rules（可选，按顺序，第一条命中的算）：按位置（游戏坐标，米）圈出的布片，换一套固定的分区权重。
    每条 {name, box: [x0, x1, y0, y1, z0, z1]（x 按 |x| 量，左右对称）, arm: 手臂分量里的点也算（缺省只看手臂以外的）,
    side: 'l' / 'r'（可选：只在这一侧）, cross: 米（可选：_S 的权重在中线两侧这么宽的一条里左右渐变，整片的围裙不在 x = 0 处裂开）,
    coat: true（按后摆的办法：区域 coat_<侧>、同侧 thigh 和 pelvis 按 coat_band 渐变；减面时在 x = 0 切开）, w: {骨骼: 权重},
    grad: {axis: 'x'（|x|）/ 'y' / 'z', at: [v0, v1], a: {骨骼: 权重}（v0 处）, b: {…}（v1 处）}, kind: force（缺省）/ region}。
    骨骼名里的 S 换成这一侧（l / r）。没写 rules 时和原来逐字节一样"""
    ax = abs(p[0])
    for r in rules:
        if (a != 0) and not r.get('arm'):
            continue
        b = r['box']
        if r.get('side') and (p[0] > 0) != (r['side'] == 'l'):
            continue
        if b[0] <= ax <= b[1] and b[2] <= p[1] <= b[3] and b[4] <= p[2] <= b[5]:
            return r
    return None


def _rule_weights(r, p, S, o):
    s = 'l' if p[0] > 0 else 'r'
    sub = lambda d: {k.replace('_S', '_' + s): v for k, v in d.items()}
    if r.get('cross'):
        c = float(_blend(p[0], r['cross']))  # 左侧的占比

        def sub(d):
            out = {}
            for k, v in d.items():
                for kk, vv in (((k.replace('_S', '_l'), v * c), (k.replace('_S', '_r'), v * (1 - c))) if '_S' in k else ((k, v),)):
                    out[kk] = out.get(kk, 0.0) + vv
            return out
    if r.get('coat'):
        c = float(_blend(S['thigh_' + s][1] - p[1], o.get('coat_band', 0.12)))
        return 'coat_' + s, {'thigh_' + s: c, 'pelvis': 1 - c}, 'force'
    if 'grad' in r:
        g = r['grad']
        v = {'x': abs(p[0]), 'y': p[1], 'z': p[2]}[g['axis']]
        t = float(smooth((v - g['at'][0]) / (g['at'][1] - g['at'][0])))
        A, B = sub(g['a']), sub(g['b'])
        w = {k: A.get(k, 0.0) * (1 - t) + B.get(k, 0.0) * t for k in set(A) | set(B)}
    else:
        w = sub(r['w'])
    reg = r.get('name', 'rule').replace('_S', '_' + s)
    return reg, w, r.get('kind', 'force')


def source_weights(f, spec):
    """每个焊接后的源顶点：(区域名, 渐变权重 {骨骼: 权重}, 覆盖级别)。覆盖级别：'force' = 不管自动蒙皮一律用这里的权重（头、手、后摆），'region' = 自动蒙皮按区域纠正"""
    o = spec.get('regions', {})
    W = f['W']
    S = f['src']
    n = len(W)
    x, y, z = W[:, 0], W[:, 1], W[:, 2]
    arm = f['arm']
    t = f['t']
    H = f['height']
    out_r = [None] * n
    out_w = [None] * n
    out_k = ['region'] * n
    neck = S['neck_01']
    head_cut = neck[1] + o.get('head_above_neck', 0.03)
    head_band = o.get('head_band', 0.03)
    trunk = [(b, S[b][1]) for b in ('pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01') if b in RBN]
    tb = o.get('trunk_band', 0.08)
    rules = o.get('rules', [])
    for i in range(n):
        p = W[i]
        a = arm[i]
        hit = _rule_hit(rules, p, a) if rules else None
        if hit is not None:
            reg, w, k_ = _rule_weights(hit, p, S, o)
            out_r[i] = reg
            out_k[i] = k_
            out_w[i] = {k: float(v) for k, v in collapse(w).items() if v > 1e-4}
            continue
        if a != 0:
            s = 'l' if a > 0 else 'r'
            L = f['lm'][s]
            ti = t[i]
            t_el, t_wr = L['t_el'] * H, L['t_wr'] * H
            Lh = L['hand_len'] * H
            if ti >= t_wr - 0.005:
                # 手：掌 / 连指手套三节 / 拇指
                th = (ti - t_wr) / Lh
                fr = spec.get('fit', {}).get('finger_frac', [0.45, 0.66, 0.84])
                if L['thumb_mask'][i]:
                    # 拇指：按到拇指根的距离分三段（拇指根贴着手掌，和 hand 渐变）
                    tp = [S['thumb_0%d_%s' % (k, s)] for k in (1, 2, 3)]
                    dd = (p - tp[0]) @ ((tp[2] - tp[0]) / (np.linalg.norm(tp[2] - tp[0]) + 1e-9))
                    l1 = np.linalg.norm(tp[1] - tp[0])
                    l2 = l1 + np.linalg.norm(tp[2] - tp[1])
                    if dd < l1:
                        c = _blend(dd, 0.02)
                        w = {'hand_' + s: 1 - c, 'thumb_01_' + s: c} if dd < 0.01 else {'thumb_01_' + s: 1.0}
                        reg = 'thumb_01_' + s
                    elif dd < l2:
                        c = _blend(dd - l2, 0.012)
                        w = {'thumb_02_' + s: 1 - c, 'thumb_03_' + s: c}
                        reg = 'thumb_02_' + s
                    else:
                        w = {'thumb_03_' + s: 1.0}
                        reg = 'thumb_03_' + s
                    if dd >= l1 - 0.006 and dd < l1:
                        w = {'thumb_01_' + s: 0.5, 'thumb_02_' + s: 0.5}
                else:
                    chain = ['hand_' + s, 'middle_01_' + s, 'middle_02_' + s, 'middle_03_' + s]
                    k = int(np.searchsorted(fr, th))
                    reg = chain[k]
                    fb = o.get('finger_band', 0.025)  # 占手长
                    w = {chain[k]: 1.0}
                    for j, ff in enumerate(fr):
                        if abs(th - ff) < fb:
                            c = smooth((th - ff) / (2 * fb) + 0.5)
                            w = {chain[j]: 1 - c, chain[j + 1]: c}
                    if ti < t_wr + 0.01:
                        c = _blend(ti - t_wr, 0.03)
                        w = {'lowerarm_' + s: 1 - c, 'hand_' + s: c}
                out_k[i] = 'force'
            elif ti >= t_el - o.get('elbow_band', 0.07):
                c = _blend(ti - t_wr, o.get('wrist_band', 0.04))
                e = _blend(ti - t_el, o.get('elbow_band', 0.07))
                w = {'upperarm_' + s: 1 - e, 'lowerarm_' + s: e * (1 - c), 'hand_' + s: e * c}
                reg = 'lowerarm_' + s if ti > t_el else 'upperarm_' + s
                # 小臂（含护腕）一律用渐变权重：UniRig 把护腕大多给了 hand，手一转护腕就跟着拧
                if ti > t_el + 0.02:
                    out_k[i] = 'force'
            else:
                # 上臂；肩口（t < 肩带）和 clavicle / spine_03 渐变
                sb = o.get('shoulder_band', 0.06)
                c = _blend(ti - 0.0, sb)
                w = {'upperarm_' + s: c, 'clavicle_' + s: (1 - c) * 0.6, 'spine_03': (1 - c) * 0.4}
                reg = 'upperarm_' + s
        elif y[i] > head_cut - head_band:
            c = _blend(y[i] - head_cut, head_band)
            w = {'Head': c, 'neck_01': 1 - c}
            reg = 'Head' if c > 0.5 else 'neck_01'
            out_k[i] = 'force' if y[i] > head_cut else 'region'
        else:
            reg, w = None, None
            # 腿 / 后摆（裆以下，或胯的高度以下、离躯干中线够远）
            s = 'l' if x[i] > 0 else 'r'
            hip = S['thigh_' + s]
            crotch = f['lm']['crotch'] * H
            kn, an = S['calf_' + s], S['foot_' + s]
            # 后摆：胯以上一点到膝下一点、在腿（中线附近按同侧的腿）的背后，离腿中心线往后超过腿的半径
            leg_r = o.get('leg_r', 0.085)
            zc = hip[2] + (kn[2] - hip[2]) * np.clip((hip[1] - y[i]) / max(1e-6, hip[1] - kn[1]), 0, 1)
            if o.get('coat', True) and kn[1] - o.get('coat_below_knee', 0.06) < y[i] < hip[1] + o.get('coat_above_hip', 0.06) and z[i] < zc - leg_r:
                c = _blend(hip[1] - y[i], o.get('coat_band', 0.12))
                w = {'thigh_' + s: c, 'pelvis': 1 - c}
                reg = 'coat_' + s
                out_k[i] = 'force'
            elif y[i] < crotch or (y[i] < hip[1] and abs(x[i]) > o.get('leg_x', 0.07)):
                if False:
                    pass
                else:
                    if y[i] > kn[1] - 0.08:
                        e = _blend(kn[1] - y[i], o.get('knee_band', 0.08))
                        hb = _blend(hip[1] - y[i] - 0.02, o.get('hip_band', 0.1))
                        w = {'thigh_' + s: hb * (1 - e), 'calf_' + s: e, 'pelvis': (1 - hb) * (1 - e)}
                        reg = 'thigh_' + s if e < 0.5 else 'calf_' + s
                    else:
                        c = _blend(an[1] + 0.02 - y[i], o.get('ankle_band', 0.05))
                        w = {'calf_' + s: 1 - c, 'foot_' + s: c}
                        reg = 'calf_' + s if c < 0.5 else 'foot_' + s
                        if y[i] < 0.06 and z[i] > S['ball_' + s][2] - 0.02:
                            c2 = _blend(z[i] - S['ball_' + s][2], 0.04)
                            w = {'foot_' + s: 1 - c2, 'ball_' + s: c2}
                            reg = 'foot_' + s
            if reg is None:
                # 躯干：按高度在相邻两节之间渐变
                yy = y[i]
                w = {trunk[0][0]: 1.0}
                reg = trunk[0][0]
                for j in range(len(trunk) - 1):
                    a0, y0 = trunk[j]
                    a1, y1 = trunk[j + 1]
                    if yy >= y0 - tb and yy < y1 + tb * 0.5:
                        c = smooth((yy - y0) / (y1 - y0))
                        w = {a0: 1 - c, a1: c}
                        reg = a0 if c < 0.5 else a1
                if yy >= trunk[-1][1]:
                    w = {'neck_01': 1.0}
                    reg = 'neck_01'
                # 胸口两侧（腋下以上、靠近肩）带一点 clavicle
                if yy > S['spine_03'][1] and abs(x[i]) > o.get('clav_x', 0.09):
                    s = 'l' if x[i] > 0 else 'r'
                    c = smooth((abs(x[i]) - o.get('clav_x', 0.09)) / 0.06) * 0.5
                    w = {k: v * (1 - c) for k, v in w.items()}
                    w['clavicle_' + s] = w.get('clavicle_' + s, 0) + c
        out_r[i] = reg
        out_w[i] = {k: float(v) for k, v in collapse(w).items() if v > 1e-4}
    return out_r, out_w, out_k


def region_bone(reg):
    # regions.rules 的区域名写成「骨骼:名字」（Head:hood、spine_03:mantle_l）：族谱按冒号前的骨骼算，调色按整个名字匹配
    return collapse_name(reg.split(':')[0].replace('coat_', 'thigh_'))


def family(n):
    fam = {n}
    par = dict(RB)
    if par.get(n):
        fam.add(par[n])
    fam |= {c for c, p in RB if p == n}
    return fam


TORSO = {'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'clavicle_l', 'clavicle_r'}  # 不在骨骼集合里的那几根不会出现


def combine(reg, band, kind, auto, mode, st):
    """一个顶点的最终权重。mode = 'band'：直接用区域渐变；'hybrid'：force 区域用渐变，其余用自动蒙皮（主导骨对不上 → 渐变；只留区域相邻的骨骼）"""
    if mode == 'band' or kind == 'force' or not auto:
        st['band' if mode == 'band' else 'force'] += 1
        return band
    rb = region_bone(reg)
    dom = max(sorted(auto), key=lambda k: auto[k])
    if dom in STRICT and dom != rb:
        st['strict'] = st.get('strict', 0) + 1
        return band
    ok = dom in family(rb) or (dom in TORSO and rb in TORSO) or dom in band
    if not ok:
        st['mismatch'] += 1
        return band
    allow = family(rb) | set(band) | (TORSO if rb in TORSO else set())
    top = {k: v for k, v in auto.items() if k in allow}
    st['kept'] += 1
    return top or band


def reassign_one(w, u, r):
    """spec.weights.reassign（可选）：UniRig 按空间远近分权重、区域也按高度划，头埋在两肩之间的体型上，上胸 / 斜方肌 / 背脊会归到头和脖子（rift_king）。
    r = {from: [骨骼…], keep: [[x0, x1, y0, y1, z0, z1], …]（源网格的单位化坐标，和 parts.box 一样）, to: 骨骼, low: {bone, y: [y0, y1]}}：
    顶点（单位化坐标 u）在 keep 外面的，from 那几根骨骼的权重挪给 to；给了 low 时，y0 以下全给 low.bone、y1 以上全给 to、中间按 smoothstep 分。别的骨骼不动。
    返回 (新权重, 挪了多少)"""
    for b in r.get('keep', []):
        if b[0] <= u[0] <= b[1] and b[2] <= u[1] <= b[3] and b[4] <= u[2] <= b[5]:
            return w, 0.0
    src = set(r['from'])
    m = sum(v for k, v in w.items() if k in src)
    if m <= 0:
        return w, 0.0
    e = {k: v for k, v in w.items() if k not in src}
    lo = r.get('low')
    t = 1.0 if not lo else float(smooth((u[1] - lo['y'][0]) / (lo['y'][1] - lo['y'][0])))
    if t > 0:
        e[r['to']] = e.get(r['to'], 0.0) + m * t
    if t < 1:
        e[lo['bone']] = e.get(lo['bone'], 0.0) + m * (1 - t)
    return e, m


def quant4(w):
    """最多 4 根、量化到 1/255、补差额到最重的那根：返回 [(骨骼, 0–255 整数)]"""
    top = sorted(((k, v) for k, v in w.items() if v > 0), key=lambda kv: (-kv[1], kv[0]))[:4]
    s = sum(v for _, v in top) or 1.0
    q = [(k, int(round(v / s * 255))) for k, v in top]
    q = [(k, v) for k, v in q if v > 0] or [(top[0][0], 255)]
    d = 255 - sum(v for _, v in q)
    q[0] = (q[0][0], q[0][1] + d)
    return q


def smooth_weights(Fd, VF, VR, o, VW):
    """spec.weights.smooth（可选）：{iters, mix, skip: [区域名或前缀*…]}：减面后的网格上，相邻顶点的权重往一起靠几遍（每遍和邻点的平均按 mix 混）。
    自动蒙皮和区域渐变拼在一起的地方（腋下、腰线）相邻两点可能各归各的骨骼，胳膊一抬短边就被拉长好几倍。skip 里的区域（头、腰间的锤子）自己不动"""
    n = len(VF)
    nb = [set() for _ in range(n)]
    for t in Fd:
        for a, b in ((0, 1), (1, 2), (2, 0)):
            nb[int(t[a])].add(int(t[b]))
            nb[int(t[b])].add(int(t[a]))
    fixed = [_rmatch(VR[i], o.get('skip', [])) for i in range(n)]
    W = []
    for w in VF:
        s_ = sum(w.values()) or 1.0
        W.append({k: w[k] / s_ for k in sorted(w)})
    m = o.get('mix', 0.5)
    for _ in range(int(o.get('iters', 3))):
        N = []
        for i in range(n):
            if fixed[i] or not nb[i]:
                N.append(W[i])
                continue
            q = {k: v * (1 - m) for k, v in W[i].items()}
            for j in sorted(nb[i]):
                for k, v in W[j].items():
                    q[k] = q.get(k, 0.0) + v * m / len(nb[i])
            N.append({k: q[k] for k in sorted(q) if q[k] > 1e-4})
        W = N
    return [VW[i] if fixed[i] else quant4(W[i]) for i in range(n)]


def drop_inner(W, F, spec, log):
    """spec.inner（可选）：{y: [y0, y1], x: 半宽, not: [[x0, x1, y0, y1, z0, z1], …]}（修形以后的米）：这一段高度里被外面一层完全罩住的面减面前去掉
    （围裙里面的大腿、围裙的里衬）。低档的围裙只有几块大三角形，里面的腿离它两三厘米，一动就从布里穿出来；去掉以后开口由减面那一步补上。
    判断：从面重心沿水平方向背离身子中线打一条射线，还能打到别的面就是里面的。not：外面挂着的件（腰间的锤子）不算遮挡，自己也不去掉"""
    o = spec.get('inner')
    if not o:
        return F
    c = W[F].mean(axis=1)

    def inb(b):
        return (c[:, 0] >= b[0]) & (c[:, 0] <= b[1]) & (c[:, 1] >= b[2]) & (c[:, 1] <= b[3]) & (c[:, 2] >= b[4]) & (c[:, 2] <= b[5])

    hang = np.zeros(len(F), dtype=bool)
    for b in o.get('not', []):
        hang |= inb(b)
    cand = (c[:, 1] > o['y'][0]) & (c[:, 1] < o['y'][1]) & (np.abs(c[:, 0]) < o['x']) & ~hang
    tree = BVHTree.FromPolygons([tuple(p) for p in W.tolist()], [tuple(t) for t in F[~hang].tolist()], all_triangles=True)
    cz = 0.5 * (c[cand, 2].min() + c[cand, 2].max())
    keep = np.ones(len(F), dtype=bool)
    for i in np.where(cand)[0]:
        d = np.array([c[i, 0], 0.0, c[i, 2] - cz])
        d /= np.linalg.norm(d) + 1e-9
        hit = tree.ray_cast(Vector(c[i] + d * 0.004), Vector(d))
        if hit[0] is not None:
            keep[i] = False
    log['inner'] = dict(candidates=int(cand.sum()), dropped=int((~keep).sum()))
    return F[keep]


# ---------------------------------------------------------------- decimate
def decimate(V, F, target, log, key, remesh=None, fill=False):
    me = bpy.data.meshes.new('dec_src')
    me.from_pydata(V.tolist(), [], F.tolist())
    if fill:
        # 切件留下的开口（背篓 / 盾牌切下来以后身子上的洞、刚性件的切面）补上：骨骼一转开口就露出来，看进去是空的
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        r = bmesh.ops.holes_fill(bm, edges=bm.edges, sides=0)
        bmesh.ops.triangulate(bm, faces=r['faces'])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
    ob = bpy.data.objects.new('dec', me)
    bpy.context.scene.collection.objects.link(ob)
    if remesh:
        # 编织的背篓这类满是小洞、碎条的件：减面会塌出洞和碎片，先按体素重建成一个闭合的壳（remesh = 体素边长，米）
        # 源网格常是单层的薄面：先加厚成有体积的壳（厚度 = remesh），体素重建才不会把它丢掉
        for o in bpy.context.scene.objects:
            o.select_set(o is ob)
        bpy.context.view_layer.objects.active = ob
        md = ob.modifiers.new('so', 'SOLIDIFY')
        md.thickness = remesh
        md.offset = 0.0
        bpy.ops.object.modifier_apply(modifier='so')
        md = ob.modifiers.new('rm', 'REMESH')
        md.mode = 'VOXEL'
        md.voxel_size = remesh * 0.6
        bpy.ops.object.modifier_apply(modifier='rm')
        md = ob.modifiers.new('tri', 'TRIANGULATE')
        bpy.ops.object.modifier_apply(modifier='tri')
        me = ob.data
    n0 = len(me.polygons)
    ratio = min(1.0, target / n0)
    tris = n0
    for it in range(10):
        ob.data = me.copy()
        md = ob.modifiers.new('dec', 'DECIMATE')
        md.decimate_type = 'COLLAPSE'
        md.ratio = ratio
        md.use_collapse_triangulate = True
        for o in bpy.context.scene.objects:
            o.select_set(o is ob)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier='dec')
        if fill:
            # 减面以后再补一遍：复杂的开口（几圈共用顶点）减面前补不上，减面以后变成简单的圈；补的面算进预算
            bm = bmesh.new()
            bm.from_mesh(ob.data)
            r = bmesh.ops.holes_fill(bm, edges=bm.edges, sides=0)
            bmesh.ops.triangulate(bm, faces=r['faces'])
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(ob.data)
            bm.free()
        tris = len(ob.data.polygons)
        if tris <= target and tris >= (0.94 if fill else 0.97) * target:
            break
        ratio = min(1.0, ratio * (target - 0.01 * target) / tris)
    Vd = np.array([v.co[:] for v in ob.data.vertices])
    Fd = np.array([p.vertices[:] for p in ob.data.polygons], dtype=np.int64)
    bpy.data.objects.remove(ob)
    if len(Fd) > target:
        raise RuntimeError('减面后 %d 个三角形，超过 %d' % (len(Fd), target))
    log.setdefault('decimate', {})[key] = dict(target=target, tris=int(len(Fd)), ratio=round(ratio, 6), source_tris=int(n0))
    return Vd, Fd


# ---------------------------------------------------------------- colour
class Sampler:
    """源网格（游戏坐标）上取颜色：最近点 → 源三角形的重心 → 贴图双线性 / 顶点色插值（线性）"""

    def __init__(self, G, F, d):
        self.G, self.F, self.d = G, F, d
        self.bvh = BVHTree.FromPolygons([tuple(p) for p in G.tolist()], [tuple(t) for t in F.tolist()], all_triangles=True)
        if d['kind'] == 'tex':
            self.h, self.w, _ = d['img'].shape

    def bary(self, p):
        loc, nrm, fi, dist = self.bvh.find_nearest(Vector(p))
        a, b, c = self.G[self.F[fi]]
        q = np.array(loc[:])
        v0, v1, v2 = b - a, c - a, q - a
        d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
        den = d00 * d11 - d01 * d01 or 1e-18
        wb = (d11 * d20 - d01 * d21) / den
        wc = (d00 * d21 - d01 * d20) / den
        w = np.clip(np.array([1 - wb - wc, wb, wc]), 0, 1)
        return fi, w / w.sum()

    def mask_at(self, p, img):
        """源网格上 p 点在一张和反照率同 UV 的灰度图（0–1，行从上往下）里的值（最近像素）"""
        fi, w = self.bary(p)
        uv = w @ self.d['UV'][fi]
        h, wd = img.shape
        return float(img[min(h - 1, max(0, int(uv[1] * h))), min(wd - 1, max(0, int(uv[0] * wd)))])

    def at(self, p):
        fi, w = self.bary(p)
        if self.d['kind'] == 'vc':
            return w @ self.d['C'][self.F[fi]]
        uv = w @ self.d['UV'][fi]
        x = uv[0] * self.w - 0.5
        y = uv[1] * self.h - 0.5
        x0, y0 = int(math.floor(x)), int(math.floor(y))
        tx, ty = x - x0, y - y0
        im = self.d['img']

        def px(i, j):
            return im[min(self.h - 1, max(0, j)), min(self.w - 1, max(0, i))]

        return px(x0, y0) * (1 - tx) * (1 - ty) + px(x0 + 1, y0) * tx * (1 - ty) + px(x0, y0 + 1) * (1 - tx) * ty + px(x0 + 1, y0 + 1) * tx * ty


GRID = [(i / 4, j / 4, (4 - i - j) / 4) for i in range(5) for j in range(5 - i)]


def grade(lin, g, y=None):
    lin = np.asarray(lin, dtype=np.float64)
    # 按饱和度分两套调色（split，可选）：{at, band, low: grade, high: grade}。角的颜色（sRGB）饱和度 < at − band 用 low，> at + band 用 high，中间平滑混。
    # 石头和铜箍同一张贴图、色相相近（暖灰 / 暖金），只能按饱和度分开（雷枢石卫：石头压成冷灰，铜箍降一点饱和）
    if g.get('split'):
        S = g['split']
        sv = l2s(np.clip(lin, 0, 1))
        sat = float((sv.max() - sv.min()) / max(float(sv.max()), 1e-6))
        bd = S.get('band', 0.08)
        t = min(1.0, max(0.0, (sat - S['at'] + bd) / (2 * bd)))
        t = t * t * (3 - 2 * t)
        return np.clip(grade(lin, S['low'], y) * (1 - t) + grade(lin, S['high'], y) * t, 0, 1)
    if g.get('tint'):
        lin = lin * np.array(g['tint'])
    yv = lin @ YW
    lin = yv + (lin - yv) * g.get('sat', 1.0)
    if g.get('post_tint'):
        lin = lin * np.array(g['post_tint'])  # 去饱和以后再染（偏黄的骨白先褪成灰、再染成冷色）
    lin = np.clip(lin, 0, None) * g.get('gain', 1.0)
    if g.get('lift', 1.0) != 1.0:
        a = g['lift']
        sv = l2s(lin)
        lin = s2l(a * sv / (1 + (a - 1) * sv))
    # 按颜色定点改色（remap）：离 src（sRGB 0–255）近的颜色往 dst 拉，权重 = smoothstep(1 − 距离 / r)，线性空间里按通道乘 (dst / src)^权重
    for rm in g.get('remap', []):
        if 'y' in rm and (y is None or not (rm['y'][0] <= y <= rm['y'][1])):
            continue  # 只在这一段高度里改（护膝和靴子同色，靠高度分开）
        sv = l2s(np.clip(lin, 0, 1)) * 255
        dd = float(np.linalg.norm(sv - np.array(rm['src'])))
        w = max(0.0, 1 - dd / rm.get('r', 40))
        if w > 0:
            w = w * w * (3 - 2 * w)
            k = s2l(np.array(rm['dst']) / 255) / np.maximum(s2l(np.array(rm['src']) / 255), 1e-6)
            lin = lin * k ** w
    return np.clip(lin, 0, 1)


def corner_colours(Vd, Fd, smp, g, fg=None):
    """fg：每个面自己的调色（None = 用 g）；区域调色（colour.regions）用"""
    out = np.zeros((len(Fd), 3, 3))
    Wg = np.array(GRID) ** 2
    for fi, tri in enumerate(Fd):
        P = Vd[tri]
        cols = np.array([smp.at(w[0] * P[0] + w[1] * P[1] + w[2] * P[2]) for w in GRID])
        gg = fg[fi] if fg is not None and fg[fi] is not None else g
        for k in range(3):
            wk = Wg[:, k] / Wg[:, k].sum()
            out[fi, k] = grade(wk @ cols, gg, P[k][1])
    return out


def paint_out(Vd, Fd, cc, Wsrc, rules, log, key):
    """spec.colour.paint（可选）：源贴图上的小瑕疵（rift_king 腰扣上一小块红）按角涂掉。每条 {box: [x0, x1, y0, y1, z0, z1]（源网格的单位化坐标，和 parts.box 一样）,
    red: [r/g, r/b]}：角在 box 里、红通道比绿 / 蓝高出这两个倍数的，换成同一个 box 里其余角颜色的中位数（逐通道）"""
    lo, hi = Wsrc.min(axis=0), Wsrc.max(axis=0)
    U = (Vd - [0.5 * (lo[0] + hi[0]), lo[1], 0.5 * (lo[2] + hi[2])]) / (hi[1] - lo[1])
    n = 0
    for r in rules:
        b = r['box']
        ib = (U[:, 0] >= b[0]) & (U[:, 0] <= b[1]) & (U[:, 1] >= b[2]) & (U[:, 1] <= b[3]) & (U[:, 2] >= b[4]) & (U[:, 2] <= b[5])
        inb = ib[Fd]
        rg, rb = r.get('red', [1.5, 1.3])
        red = (cc[..., 0] > rg * cc[..., 1]) & (cc[..., 0] > rb * cc[..., 2]) & inb
        ok = inb & ~red
        if not red.any() or not ok.any():
            continue
        cc[red] = np.median(cc[ok], axis=0)
        n += int(red.sum())
    log.setdefault('paint', {})[key] = n
    return cc


def weld_corners(Fd, cc, tol, sel=None):
    """一角一色的顶点：同一个位置上颜色差不超过 tol（0–255 的通道差）的角并成一个顶点（颜色取平均，量化到 8 位）。
    sel：只处理这些面（发光面 / 本体分开导出）。返回 (每个新顶点的原位置序号, 颜色 0–1, 每个面三个角的新顶点序号)"""
    faces = np.where(sel)[0] if sel is not None else np.arange(len(Fd))
    corners = {}
    for fi in faces:
        for k in range(3):
            corners.setdefault(int(Fd[fi, k]), []).append((int(fi), k))
    src, col = [], []
    cidx = {}
    for v in sorted(corners):
        cl = []
        for fi, k in corners[v]:
            c8 = np.clip(cc[fi, k], 0, 1) * 255
            for g in cl:
                if np.max(np.abs(g[0] / g[1] - c8)) <= tol:
                    g[0] += c8
                    g[1] += 1
                    g[2].append((fi, k))
                    break
            else:
                cl.append([c8.copy(), 1, [(fi, k)]])
        for g in cl:
            n = len(src)
            src.append(v)
            col.append(np.round(g[0] / g[1]) / 255)
            for fi, k in g[2]:
                cidx[(fi, k)] = n
    I = [[cidx[(int(fi), k)] for k in range(3)] for fi in faces]
    return np.array(src, dtype=np.int64), np.array(col), np.array(I, dtype=np.int64)


def colour_smooth(Fd, cc, FR, spec, log, key, skip=None):
    """spec.colour.smooth（可选，hero-closeup；不写时颜色和原来逐字节一样）：源贴图里烘进去的明暗斑（AI 反照率上一块块的高光 / 暗斑，
    近景特写里像迷彩）按角做保边的低通。图：每个角连同一个面的另两个角、同一个顶点上的其他角（区域边界不切开：骨骼区域不是材质边界，
    切开会在区域交界留下锯齿状的色带；split 里列的区域只和自己连），
    权重 = exp(−|色度差|² / sc² − 亮度差² / sy²)（显示空间 0–1，色度 = 颜色 − 亮度），按原色算一次，迭代 iters 次（扩散半径约 √iters 条边）。
    色差大的边界（衣服 / 皮肤 / 腰带）权重近 0，保留；同色系里的斑抹平。
    {iters, sc, sy, mix（0–1，和原色混合）, split: [区域名或前缀*], regions: {区域名或前缀*: {sc, sy} 或 false（这个区域不动）}}；skip：不动的面（发光面）"""
    so = spec.get('colour', {}).get('smooth')
    if not so:
        return cc
    nF = len(Fd)
    M = nF * 3
    S = l2s(cc.reshape(-1, 3))
    Y = S @ YW
    Ch = S - Y[:, None]
    sc = np.full(M, float(so.get('sc', 0.1)))
    sy = np.full(M, float(so.get('sy', 0.2)))
    on = np.ones(M, dtype=bool)
    for pat, ov in so.get('regions', {}).items():
        mk = np.repeat(np.array([_rmatch(r, pat) for r in FR], dtype=bool), 3)
        if not ov:
            on[mk] = False
            continue
        if 'sc' in ov:
            sc[mk] = float(ov['sc'])
        if 'sy' in ov:
            sy[mk] = float(ov['sy'])
    if skip is not None:
        on &= ~np.repeat(np.asarray(skip, dtype=bool), 3)
    # 连通分组：split 里的区域各自一组，其余全部一组（0）
    sp = so.get('split') or []
    rid = {r: i + 1 for i, r in enumerate(sorted(set(FR))) if any(_rmatch(r, w) for w in sp)}
    creg = np.repeat(np.array([rid.get(r, 0) for r in FR], dtype=np.int64), 3)
    f3 = np.arange(nF, dtype=np.int64) * 3
    I = [f3, f3 + 1, f3]
    J = [f3 + 1, f3 + 2, f3 + 2]
    vid = Fd.reshape(-1)
    order = np.argsort(vid, kind='stable')
    vs = vid[order]
    st = np.flatnonzero(np.r_[True, vs[1:] != vs[:-1]])
    en = np.r_[st[1:], len(vs)]
    for a, b in zip(st, en):
        if b - a < 2:
            continue
        g = order[a:b]
        iu, ju = np.triu_indices(b - a, 1)
        I.append(g[iu])
        J.append(g[ju])
    I = np.concatenate(I)
    J = np.concatenate(J)
    keep = on[I] & on[J] & (creg[I] == creg[J])
    I, J = I[keep], J[keep]
    I, J = np.r_[I, J], np.r_[J, I]
    dC = ((Ch[I] - Ch[J]) ** 2).sum(axis=1)
    dY = (Y[I] - Y[J]) ** 2
    w = np.exp(-dC / (sc[I] * sc[J]) - dY / (sy[I] * sy[J]))
    den = 1.0 + np.bincount(I, weights=w, minlength=M)
    X = S.copy()
    for _ in range(int(so.get('iters', 8))):
        num = X.copy()
        for c in range(3):
            num[:, c] += np.bincount(I, weights=w * X[J, c], minlength=M)
        X = np.where(on[:, None], num / den[:, None], S)
    mix = float(so.get('mix', 1.0))
    X = S + (X - S) * mix
    d = np.abs(X - S).max(axis=1)
    log.setdefault('smooth', {})[key] = dict(corners=int(on.sum()), edges=int(len(I) // 2), moved=int((d > 2 / 255).sum()), mean_d255=round(float(d[on].mean() * 255), 2), max_d255=round(float(d.max() * 255), 1))
    return s2l(X).reshape(nF, 3, 3)


def face_regions(Fd, VR):
    """每个面的区域：三个角里出现最多的（并列取第一个角的）"""
    out = []
    for tri in Fd:
        r = [VR[int(v)] for v in tri]
        out.append(max(r, key=lambda x: (r.count(x), -r.index(x))))
    return out


def _rmatch(reg, want):
    """区域名匹配：'part_basket'、'Head'，或者前缀加 *（'upperarm*'）"""
    if want is None:
        return True
    ws = want if isinstance(want, list) else [want]
    return any(reg == w or (w.endswith('*') and reg.startswith(w[:-1])) for w in ws)


_MASKS = {}


def load_mask(spec, rule):
    """glow 规则的 mask：源模型目录里的 8 位灰度图（白 = 发光，和反照率同尺寸、同 UV）→ 0–1 数组（行和 Sampler 一样从上往下）"""
    path = os.path.join(os.path.dirname(source_path(spec)), rule['mask'])
    bim = bpy.data.images.load(path)
    w, h = bim.size
    px = np.empty(w * h * 4, dtype=np.float32)
    bim.pixels.foreach_get(px)
    bpy.data.images.remove(bim)
    return px.reshape(h, w, 4)[::-1, :, 0].astype(np.float64)


def glow_faces(Vd, Fd, cc, FR, spec, log, key, smp=None):
    """spec.glow：发光面（游戏端按元素色自发光的第二个图元）。每条规则 {region, not_region, hue [lo, hi]（0–1，可跨 0）, sat, val [lo, hi], y [lo, hi]（米）,
    darkest（只取符合条件里最暗的这一比例）, set（发光面的颜色，sRGB 0–255）}；面色 = 三个角的平均（sRGB），按 HSV 判断。返回每个面是否发光"""
    import colorsys
    rules = spec.get('glow') or []
    mask = np.zeros(len(Fd), dtype=bool)
    if not rules:
        return mask
    S = l2s(cc.mean(axis=1))
    HSV = np.array([colorsys.rgb_to_hsv(*c) for c in S])
    cy = Vd[Fd].mean(axis=1)[:, 1]
    stat = []
    for r in rules:
        m = np.array([_rmatch(FR[i], r.get('region')) and not (r.get('not_region') and _rmatch(FR[i], r['not_region'])) for i in range(len(Fd))])
        if 'mask' in r:
            # 发光遮罩（mini-anim：ai3d 随模型给的 glow_mask.png）：面上 GRID 那些采样点在遮罩里的平均值 ≥ thr（缺省 0.5）就发光
            if smp is None or smp.d['kind'] != 'tex':
                raise RuntimeError('glow.mask 要带反照率贴图的源网格')
            img = _MASKS.get(r['mask'])
            if img is None:
                img = _MASKS[r['mask']] = load_mask(spec, r)
            thr = r.get('thr', 0.5)
            for i in np.where(m)[0]:
                P = Vd[Fd[i]]
                m[i] = np.mean([smp.mask_at(w[0] * P[0] + w[1] * P[1] + w[2] * P[2], img) for w in GRID]) >= thr
        if 'hue' in r:
            lo, hi = r['hue']
            h = HSV[:, 0]
            m &= ((h >= lo) & (h <= hi)) if lo <= hi else ((h >= lo) | (h <= hi))
        if 'sat' in r:
            m &= HSV[:, 1] >= r['sat']
        if 'val' in r:
            m &= (HSV[:, 2] >= r['val'][0]) & (HSV[:, 2] <= r['val'][1])
        if 'y' in r:
            m &= (cy >= r['y'][0]) & (cy <= r['y'][1])
        if 'box' in r:
            # box：[[x0, x1, y0, y1, z0, z1], …]，面重心落在其中一个里（减面后网格的单位化坐标：脚底 y = 0、身高 1、x / z 以包围盒为中心）。
            # 颜色和身子一样、只能按位置挑的件用（rift_king 左肩那两根灰晶）
            vlo, vhi = Vd.min(axis=0), Vd.max(axis=0)
            U = (Vd[Fd].mean(axis=1) - [0.5 * (vlo[0] + vhi[0]), vlo[1], 0.5 * (vlo[2] + vhi[2])]) / (vhi[1] - vlo[1])
            ib = np.zeros(len(Fd), dtype=bool)
            for b in r['box']:
                ib |= (U[:, 0] >= b[0]) & (U[:, 0] <= b[1]) & (U[:, 1] >= b[2]) & (U[:, 1] <= b[3]) & (U[:, 2] >= b[4]) & (U[:, 2] <= b[5])
            m &= ib
        if r.get('darkest') and m.any():
            idx = np.where(m)[0]
            keep = idx[np.argsort(HSV[idx, 2], kind='stable')[:max(1, int(round(r['darkest'] * len(idx))))]]
            m = np.zeros(len(Fd), dtype=bool)
            m[keep] = True
        if r.get('set'):
            cc[m] = s2l(np.array(r['set'], dtype=np.float64) / 255)
        mask |= m
        stat.append(int(m.sum()))
    log.setdefault('glow', {})[key] = dict(faces=int(mask.sum()), per_rule=stat)
    return mask


# ---------------------------------------------------------------- bars（parts[].bars）
def bar_mesh(b, shift):
    """一根脚本化的方棱柱折杆：{pts: [[x, y, z], …]（件自己的源坐标）, r: [每个点的半宽], rz: 前后的半厚（缺省同 r）, col: sRGB}。杆在 xy 平面里弯，两头封口。返回 (V, F, col)"""
    P = np.array(b['pts'], dtype=np.float64)
    n = len(P)
    V, F = [], []
    for i in range(n):
        d = P[min(n - 1, i + 1)] - P[max(0, i - 1)]
        s = np.array([d[1], -d[0], 0.0])
        s /= np.linalg.norm(s) + 1e-12
        r = b['r'][i] if isinstance(b['r'], list) else b['r']
        rz = b.get('rz', r)
        for a, c in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            V.append(P[i] + s * a * r + np.array([0.0, 0.0, c * rz]) + shift[0])
    for i in range(n - 1):
        for k in range(4):
            a, c = i * 4 + k, i * 4 + (k + 1) % 4
            F += [[a, c, c + 4], [a, c + 4, a + 4]]
    e = (n - 1) * 4
    F += [[0, 2, 1], [0, 3, 2], [e, e + 1, e + 2], [e, e + 2, e + 3]]
    V, F = np.array(V), np.array(F, dtype=np.int64)
    # 朝外：有符号体积为正
    if np.einsum('ij,ij->i', V[F[:, 0]], np.cross(V[F[:, 1]], V[F[:, 2]])).sum() < 0:
        F = F[:, ::-1].copy()
    return V, F, b['col']


# ---------------------------------------------------------------- coat split / fist
def coat_split(Vd, Fd, Wsrc, WF, bvh, regs, spec, log, key):
    """后摆在 x = 0 切开（只切后摆的面）：跨过 x = 0 的后摆三角形按平面切开，缝上的边拆开，两半各跟各的腿。
    返回 (顶点, 三角形, 每个顶点属于哪一侧（+1 左 / -1 右 / 0 不在缝上或不是后摆）)"""
    def reg_of(p):
        loc, nrm, fi, d = bvh.find_nearest(Vector(p))
        tri = WF[fi]
        dd = [np.linalg.norm(Wsrc[t] - p) for t in tri]
        return regs[tri[int(np.argmin(dd))]]

    vreg = [reg_of(p) for p in Vd]
    coat = np.array([sum(vreg[v].startswith('coat_') for v in tri) >= 2 for tri in Fd])
    side0 = np.zeros(len(Vd), dtype=np.int64)
    if not spec.get('regions', {}).get('coat_split', True) or not coat.any():
        log.setdefault('coat', {})[key] = dict(faces=int(coat.sum()), split=0)
        return Vd, Fd, side0
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in Vd.tolist()]
    L = bm.faces.layers.int.new('coat')
    for k, (a, b, c) in enumerate(Fd.tolist()):
        try:
            fc = bm.faces.new((vs[a], vs[b], vs[c]))
            fc[L] = int(coat[k])
        except ValueError:
            pass
    bm.verts.index_update()
    bm.edges.index_update()
    bm.faces.index_update()
    sel = [fc for fc in bm.faces if fc[L] and min(v.co.x for v in fc.verts) < -1e-6 and max(v.co.x for v in fc.verts) > 1e-6]
    if sel:
        es = {e.index: e for fc in sel for e in fc.edges}
        vv = {v.index: v for fc in sel for v in fc.verts}
        geom = [es[k] for k in sorted(es)] + sel + [vv[k] for k in sorted(vv)]
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-6, plane_co=(0, 0, 0), plane_no=(1, 0, 0))
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    seam = [e for e in bm.edges if all(abs(v.co.x) < 1e-5 for v in e.verts) and len(e.link_faces) == 2 and all(fc[L] for fc in e.link_faces)
            and (e.link_faces[0].calc_center_median().x > 0) != (e.link_faces[1].calc_center_median().x > 0)]
    bmesh.ops.split_edges(bm, edges=seam)
    bm.verts.index_update()
    bm.faces.index_update()
    V2 = np.array([v.co[:] for v in bm.verts])
    F2 = np.array([[v.index for v in fc.verts] for fc in bm.faces], dtype=np.int64)
    side = np.zeros(len(V2), dtype=np.int64)
    for v in bm.verts:
        cf = [fc for fc in v.link_faces if fc[L]]
        if cf and abs(v.co.x) < 0.03:
            mx = sum(fc.calc_center_median().x for fc in cf)
            side[v.index] = 1 if mx > 0 else -1
    bm.free()
    log.setdefault('coat', {})[key] = dict(faces=int(coat.sum()), cut_faces=len(sel), seam_edges=len(seam), tris=int(len(F2)))
    return V2, F2, side


ARM_B = ('upperarm_', 'lowerarm_', 'hand_', 'index_', 'middle_', 'ring_', 'pinky_', 'thumb_')


def arm_split(Vd, Fd, VW, VR, spec, log, key):
    """regions.arm_split（可选，高度 y）：A 字站姿里袖口贴着肋部，源网格在那里是连着的，抬起手臂会拉出一片蹼。
    y 以下一头跟手臂、一头跟躯干的三角形，整片归多数角那一边：少数角复制一份顶点、用这一片里多数角的权重。不增减三角形；VW / VR 就地加长"""
    y = spec.get('regions', {}).get('arm_split')
    if y is None:
        return Vd, Fd
    aw = [sum(w for n, w in q if n.startswith(ARM_B)) / 255 for q in VW]
    Vd, Fd = list(Vd), np.array(Fd).copy()
    dup, cut = {}, 0
    for fi, tri in enumerate(Fd.tolist()):
        a = [aw[v] for v in tri]
        if max(a) - min(a) < 0.4 or max(Vd[v][1] for v in tri) > y:
            continue
        on = [x > 0.5 for x in a]
        side = sum(on) >= 2
        keep = [v for v, o in zip(tri, on) if o == side]
        ref = max(keep, key=lambda v: (aw[v] if side else -aw[v], -v))
        cut += 1
        for k in range(3):
            if on[k] != side:
                kk = (tri[k], side)
                if kk not in dup:
                    dup[kk] = len(Vd)
                    Vd.append(Vd[tri[k]])
                    VW.append(list(VW[ref]))
                    VR.append(VR[ref])
                Fd[fi, k] = dup[kk]
    log.setdefault('arm_split', {})[key] = dict(y=y, faces=cut, verts=len(dup))
    return np.array(Vd), Fd


def _rot(axis, ang):
    a = np.asarray(axis, dtype=np.float64)
    a = a / np.linalg.norm(a)
    c, s_ = math.cos(ang), math.sin(ang)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + s_ * K + (1 - c) * (K @ K)


def bake_fist(Vd, VW, f, spec, log, key):
    """四指（连指手套三节）绕各自的指节转进掌心：转轴 = hero_fit 量的 curl_axis（手的轴 × 掌心朝向），角度 spec.fist（缺省 [1.25, 1.25, 0.35] 弧度，
    前两节和现网主角的卷曲一样）。顶点按权重混合（线性蒙皮），四指 / 拇指骨骼的枢轴跟着挪。返回 (新顶点, 新的骨骼枢轴表)"""
    ang = spec.get('fist', [1.25, 1.25, 0.35])
    src = {k: np.array(v, dtype=np.float64) for k, v in f['src'].items()}
    if ang is False:
        # 不卷拳（游魂的爪子张着；仆从没有手骨）
        return Vd, src
    M = {}
    for s in 'lr':
        ax = f['lm'][s]['curl_axis']
        R, t = np.eye(3), np.zeros(3)
        for k in (1, 2, 3):
            piv = R @ f['src']['middle_0%d_%s' % (k, s)] + t
            Rk = _rot(ax, ang[k - 1])
            R, t = Rk @ R, Rk @ (t - piv) + piv
            for fn in ('index', 'middle', 'ring', 'pinky'):
                n = '%s_0%d_%s' % (fn, k, s)
                M[n] = (R.copy(), t.copy())
                if k > 1:
                    pr = '%s_0%d_%s' % (fn, k - 1, s)
                    src[n] = M[pr][0] @ f['src'][n] + M[pr][1]
        # fist_thumb（可选）[角度, 缩放]：手套的拇指伸直着贴不住拳头（gunner-hero），拇指第二节往外的部分绕同一根轴转进来、顺便收短一点
        if spec.get('fist_thumb'):
            ta, tk = spec['fist_thumb']
            piv = f['src']['thumb_02_' + s]
            R = _rot(ax, ta) * tk
            for n in ('thumb_02_' + s, 'thumb_03_' + s):
                M[n] = (R, piv - R @ piv)
                src[n] = R @ f['src'][n] + M[n][1]
    out = Vd.copy()
    moved = 0
    for i, q in enumerate(VW):
        if not any(n in M for n, _ in q):
            continue
        p = Vd[i]
        acc = np.zeros(3)
        for n, w in q:
            if n in M:
                R, t = M[n]
                acc += (w / 255) * (R @ p + t)
            else:
                acc += (w / 255) * p
        out[i] = acc
        moved += 1
    log.setdefault('fist', {})[key] = dict(angles=ang, verts=moved)
    return out, src


# ---------------------------------------------------------------- face (eyes)
def face_fix(Vd, Fd, cc, VW, spec, log, key):
    """源贴图里的眼睛是一道横着的暗条（近看像闭着眼）：暗条那一片的角改成提亮的肤色，再贴两只小的深色眼睛和两道细眉（小片几何，全绑 Head）。
    暗条按位置找：头部正面、spec.face.band 高度里亮度低于 dark 的角；找不到就按 spec.face 里写的位置。返回 [(顶点, 三角形, 线性颜色), ...]"""
    fo = spec.get('face')
    if not fo:
        return []
    Yw = np.array([0.2126, 0.7152, 0.0722])
    head = np.array([sum(w for n, w in q if n in ('Head', 'head_leaf')) >= 128 for q in VW])
    band = fo.get('band', [1.70, 1.80])
    hb_ = head & (Vd[:, 1] > band[0]) & (Vd[:, 1] < band[1]) & (np.abs(Vd[:, 0]) < fo.get('zx', 0.05))
    zmax = Vd[hb_, 2].max() if hb_.any() else 0  # 脸这一段的最前面（头发尖不算）
    dark = fo.get('dark', 0.06)
    skin = s2l(np.array(fo.get('skin', [226, 184, 166])) / 255)
    pts = []
    for fi, tri in enumerate(Fd):
        for k in range(3):
            v = int(tri[k])
            p = Vd[v]
            if head[v] and band[0] < p[1] < band[1] and p[2] > zmax - fo.get('depth', 0.09) and abs(p[0]) < fo.get('xmax', 0.07) and float(cc[fi, k] @ Yw) < dark:
                pts.append((fi, k, p))
    for fi, k, p in pts:
        cc[fi, k] = skin
    if not pts and not fo.get('force'):
        log.setdefault('face', {})[key] = dict(dark_corners=0)
        return []
    # force：贴图上的眼睛减面以后一个角都没剩下（或者已经被 head.snap 涂平），按写死的 eye_x / eye_y 贴
    Q = np.array([p for _, _, p in pts]) if pts else np.zeros((1, 3))
    yc = fo.get('eye_y', float(np.median(Q[(np.abs(Q[:, 0]) > 0.015) & (np.abs(Q[:, 0]) < 0.06), 1])) if ((np.abs(Q[:, 0]) > 0.015) & (np.abs(Q[:, 0]) < 0.06)).any() else float(np.median(Q[:, 1]))) + fo.get('eye_dy', 0.0)
    out = []
    bvh = BVHTree.FromPolygons([tuple(p) for p in Vd.tolist()], [tuple(t) for t in Fd.tolist()], all_triangles=True)
    eyes = {}
    # 两只眼左右对称：x 取两侧暗角 |x| 中位数的平均（只看离中线 0.015–0.06 的，脸侧的暗角不算）
    ax = np.abs(Q[:, 0])
    core = Q[(ax > 0.015) & (ax < 0.06)]
    ex = fo.get('eye_x', float(np.mean([np.median(np.abs(core[sg * core[:, 0] > 0][:, 0])) for sg in (1, -1) if (sg * core[:, 0] > 0).any()])) if len(core) else 0.04)
    for sg in (1, -1):
        xc = sg * ex
        eyes[sg] = xc

        def disc(cx, cy, rx, ry, col, lift, n=8, tilt=0.0):
            hit = bvh.ray_cast(Vector((cx, cy, zmax + 0.2)), Vector((0, 0, -1)))
            if hit[0] is None:
                return None
            c = np.array(hit[0][:]) + np.array(hit[1][:]) * lift
            nn = np.array(hit[1][:])
            ux = np.array([1.0, 0, 0]) - nn * nn[0]
            ux /= np.linalg.norm(ux)
            uy = np.cross(nn, ux)
            V = [c]
            for i in range(n):
                a = 2 * math.pi * i / n
                V.append(c + ux * (rx * math.cos(a)) + uy * (ry * math.sin(a) + tilt * rx * math.cos(a)))
            return [x.tolist() for x in V], [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)], col

        e = disc(xc, yc, fo.get('eye_r', [0.0085, 0.0095])[0], fo.get('eye_r', [0.0085, 0.0095])[1], s2l(np.array(fo.get('eye_col', [28, 24, 40])) / 255), 0.0025)
        if e:
            out.append(e)
        br = disc(xc + sg * 0.002, yc + fo.get('brow_dy', 0.019), fo.get('brow_r', [0.017, 0.0032])[0], fo.get('brow_r', [0.017, 0.0032])[1],
                  s2l(np.array(fo.get('brow_col', [94, 92, 120])) / 255), 0.0025, n=8, tilt=-sg * fo.get('brow_tilt', 0.12))
        if br:
            out.append(br)
    for q in fo.get('discs', []):
        # discs（可选）：再贴几片小圆片（推到额头上的护目镜的镜片：减面以后只剩两三个三角形，看不出是圆的）。{x, y, r: [rx, ry], col, lift, n}，从正面往后打到哪就贴在哪
        e = disc(q['x'], q['y'], q['r'][0], q['r'][1], s2l(np.array(q['col']) / 255), q.get('lift', 0.003), n=q.get('n', 8))
        if e:
            out.append(e)
    log.setdefault('face', {})[key] = dict(dark_corners=len(pts), eye_y=round(yc, 4), eye_x={str(k): round(v, 4) for k, v in eyes.items()}, pieces=len(out))
    return out


def head_fix(Vd, Fd, cc, VR, smp, spec, log, key):
    """spec.head（可选，修形以后的米）：减面把头上的小色块糊成渐变（额带、胡子、光头分不清），按面重新定色，再换一条脚本化的额带、压平头发。
    zone：{y: 下限, x: 半宽}，只管这一块（不含刚性件）；
    snap：[{src, dst, name}]：一个面在源贴图上取 15 个点，每个点归到颜色最近的 src，得票最多的那一类整面涂 dst（sRGB；null = 不改）；
    plain：[[|x| 下限, 上限, y0, y1, z0, z1], …]：重心落在里面的面一律算第一类（额头、鼻子上零碎的眉毛 / 胡子色块）；写了第 7 项（类名）就算那一类（下巴的胡子）；
    hair：{of: 类名, y: 下限, back: z 上限, dst, y0, ky, z0, kz, kx, xmax}：of 这一类里高过 y 或比 back 更靠后的面算头发，涂 dst；
      它们的顶点高过 y0 的往下压到 ky 倍、比 z0 更靠后的往前收到 kz 倍、横向放宽 kx 倍、不超过 xmax（一条冠子变成贴着后脑勺的一片）；
    band：{y: [前, 后], h: 宽, out: 离头皮, n: 段数, zc, col}：绕头一圈的布带，半径按头皮量。返回额带的小片（同 face_fix，全绑 Head）"""
    o = spec.get('head')
    if not o:
        return Vd, []
    zn = o['zone']
    part = np.array([r.startswith('part_') for r in VR])
    c = Vd[Fd].mean(axis=1)
    sel = np.where((c[:, 1] > zn['y']) & (np.abs(c[:, 0]) < zn['x']) & ~part[Fd].any(axis=1))[0]
    src = np.array([q['src'] for q in o['snap']], dtype=np.float64)
    hr = o.get('hair')
    cnt, hv, skull = {}, set(), []
    for fi in sel:
        P = Vd[Fd[fi]]
        S = l2s(np.array([smp.at(w[0] * P[0] + w[1] * P[1] + w[2] * P[2]) for w in GRID])) * 255
        k = int(np.bincount(((S[:, None] - src[None]) ** 2).sum(axis=2).argmin(axis=1), minlength=len(src)).argmax())
        q = o['snap'][k]
        nm, dst = q['name'], q['dst']
        pb = next((b for b in o.get('plain', []) if b[0] <= abs(c[fi, 0]) <= b[1] and b[2] <= c[fi, 1] <= b[3] and b[4] <= c[fi, 2] <= b[5]), None)
        if pb:
            q = next(q for q in o['snap'] if q['name'] == pb[6]) if len(pb) > 6 else o['snap'][0]
            nm, dst = q['name'], q['dst']
        if hr and nm == hr['of'] and (c[fi, 1] > hr['y'] or c[fi, 2] < hr['back']):
            nm, dst = 'hair', hr['dst']
            hv.update(int(v) for v in Fd[fi])
        if nm != 'hair':
            skull.append(fi)
        cnt[nm] = cnt.get(nm, 0) + 1
        if dst is not None:
            cc[fi] = s2l(np.array(dst, dtype=np.float64) / 255)
    if o.get('crown'):
        # crown：{y0, ky}：头皮高过 y0 的往下压（原来布带翻起来的上沿涂成肤色以后像头顶上的两个尖）
        Vd = Vd.copy()
        for v in sorted(set(int(v) for fi in skull for v in Fd[fi]) - hv):
            if Vd[v, 1] > o['crown']['y0']:
                Vd[v, 1] = o['crown']['y0'] + (Vd[v, 1] - o['crown']['y0']) * o['crown']['ky']
    out = []
    if o.get('band'):
        b = o['band']
        tree = BVHTree.FromPolygons([tuple(p) for p in Vd.tolist()], [tuple(t) for t in Fd[skull].tolist()], all_triangles=True)
        n = b['n']
        sub = 4  # 每段再细分着量，顶点取两边半段里最大的：布带不被头皮穿出来
        fine = []
        for i in range(n * sub):
            a = 2 * math.pi * i / (n * sub)
            d = np.array([math.sin(a), 0.0, math.cos(a)])
            ym = b['y'][1] + (b['y'][0] - b['y'][1]) * (0.5 + 0.5 * math.cos(a))
            rr = []
            for dy in (-0.5, 0.0, 0.5):
                # 从外往里打，取最外一层头皮（头发的面不在树里）；被头发盖着、没打到的方向按两边插值
                h = tree.ray_cast(Vector(np.array([0.0, ym + dy * b['h'], b['zc']]) + d * 0.5), Vector(-d), 0.5)
                if h[0] is not None:
                    rr.append(0.5 - h[3])
            fine.append((d, ym, max(rr) if rr else 0.0))
        ok = [i for i, q in enumerate(fine) if q[2] > 0]
        fr = np.interp(np.arange(len(fine)), ok, [fine[i][2] for i in ok], period=len(fine))
        fine = [(d, ym, float(fr[i])) for i, (d, ym, _) in enumerate(fine)]
        R = [(fine[i * sub][0], fine[i * sub][1], max(fine[(i * sub + j) % (n * sub)][2] for j in range(-(sub // 2), sub // 2 + 1))) for i in range(n)]
        med = float(np.median([r for _, _, r in R]))
        V, T = [], []
        for i, (d, ym, r) in enumerate(R):
            r = min(max(r, 0.7 * med), 1.35 * med) + b['out']
            C = np.array([0.0, 0.0, b['zc']])
            for y, rr in ((ym - 0.5 * b['h'], r), (ym + 0.5 * b['h'], r), (ym + 0.5 * b['h'], r - 2.5 * b['out'])):
                V.append((C + d * rr + np.array([0.0, y, 0.0])).tolist())
            j = (i + 1) % n
            A, B = 3 * i, 3 * j
            T += [(A, B, B + 1), (A, B + 1, A + 1), (A + 1, B + 1, B + 2), (A + 1, B + 2, A + 2)]
        out.append((V, T, s2l(np.array(b['col'], dtype=np.float64) / 255)))
    if hr and hv:
        Vd = Vd.copy()
        for v in sorted(hv):
            x, y, z = Vd[v]
            if y > hr['y0']:
                y = hr['y0'] + (y - hr['y0']) * hr['ky']
            if z < hr['z0']:
                z = hr['z0'] + (z - hr['z0']) * hr['kz']
            x = min(hr['xmax'], max(-hr['xmax'], x * hr['kx']))
            Vd[v] = (x, y, z)
    log.setdefault('head', {})[key] = dict(faces=cnt, hair_verts=len(hv), band=sum(len(t) for _, t, _ in out))
    return Vd, out


# ---------------------------------------------------------------- build one LOD
def build_lod(key, target, Wsrc, WF, f, regs, bands, kinds, auto_src, mode, smp, spec, out, name, log, pgeo=()):
    # 刚性件各自的三角形预算：parts[i].tris = {hi, lo}；身子拿剩下的
    ptg = [int(p_['tris'][key]) for p_, _, _ in pgeo]
    Vd, Fd = decimate(Wsrc, drop_inner(Wsrc, WF, spec, log), target - sum(ptg), log, key, fill=bool(pgeo))
    bvh0 = BVHTree.FromPolygons([tuple(p) for p in Wsrc.tolist()], [tuple(t) for t in WF.tolist()], all_triangles=True)
    Vd, Fd, vside = coat_split(Vd, Fd, Wsrc, WF, bvh0, regs, spec, log, key)
    # 减面后的每个顶点：源网格上最近点所在三角形，区域取重心最大的那个角，权重按重心插值（区域渐变 / 自动蒙皮各插各的）
    bvh = BVHTree.FromPolygons([tuple(p) for p in Wsrc.tolist()], [tuple(t) for t in WF.tolist()], all_triangles=True)
    if auto_src is not None:
        AG, AF, AW = auto_src
        abvh = BVHTree.FromPolygons([tuple(p) for p in AG.tolist()], [tuple(t) for t in AF.tolist()], all_triangles=True)
    st = dict(band=0, force=0, mismatch=0, kept=0)
    VW = []
    VR = []
    VF = []  # 量化前的权重（weights.smooth 用）
    SM = spec.get('weights', {}).get('smooth')
    RE = spec.get('weights', {}).get('reassign')
    if RE:
        # 单位化坐标（hf.unit_frame）：焊接后的源网格是源 GLB 等比缩放、平移过来的，按它的包围盒算和按源 GLB 算是同一套
        ulo, uhi = Wsrc.min(axis=0), Wsrc.max(axis=0)
        uc = np.array([0.5 * (ulo[0] + uhi[0]), ulo[1], 0.5 * (ulo[2] + uhi[2])])
        uh = uhi[1] - ulo[1]
        rst = dict(verts=0, weight=0.0)

    def bary(G, Fx, tree, p):
        loc, nrm, fi, d = tree.find_nearest(Vector(p))
        a, b, c = G[Fx[fi]]
        q = np.array(loc[:])
        v0, v1, v2 = b - a, c - a, q - a
        d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
        den = d00 * d11 - d01 * d01 or 1e-18
        wb = (d11 * d20 - d01 * d21) / den
        wc = (d00 * d21 - d01 * d20) / den
        w = np.clip(np.array([1 - wb - wc, wb, wc]), 0, 1)
        return fi, w / w.sum()

    for p in Vd:
        fi, bw = bary(Wsrc, WF, bvh, p)
        tri = WF[fi]
        dom = tri[int(np.argmax(bw))]
        reg, kind = regs[dom], kinds[dom]
        # 渐变权重：只插值同一区域族的角（跨区域的三角形取主导角的）
        band = {}
        for k in range(3):
            if region_bone(regs[tri[k]]) in family(region_bone(reg)) or regs[tri[k]] == reg:
                for nn, ww in bands[tri[k]].items():
                    band[nn] = band.get(nn, 0.0) + ww * bw[k]
        if not band:
            band = dict(bands[dom])
        auto = None
        if auto_src is not None:
            afi, abw = bary(AG, AF, abvh, p)
            auto = {}
            for k in range(3):
                for nn, ww in AW[AF[afi][k]].items():
                    auto[nn] = auto.get(nn, 0.0) + ww * abw[k]
        vi = len(VW)
        if reg.startswith('coat_') and vside[vi] != 0:
            # 后摆切开以后，缝上的顶点按它所在那一侧的面定左右（位置相同的两份顶点分给两条腿）
            sd = 'l' if vside[vi] > 0 else 'r'
            reg = 'coat_' + sd
            c = float(_blend(f['src']['thigh_' + sd][1] - p[1], spec.get('regions', {}).get('coat_band', 0.12)))
            VF.append({'thigh_' + sd: c, 'pelvis': 1 - c})
            VW.append(quant4(VF[-1]))
            st['force'] += 1
        else:
            w = combine(reg, band, kind, auto, mode, st)
            if RE:
                w, mv = reassign_one(w, (np.asarray(p) - uc) / uh, RE)
                if mv > 0:
                    rst['verts'] += 1
                    rst['weight'] += mv
            VF.append(w)
            VW.append(quant4(w))
        VR.append(reg)
    if SM:
        VW = smooth_weights(Fd, VF, VR, SM, VW)
    log.setdefault('weights', {})[key] = st
    if RE:
        log.setdefault('reassign', {})[key] = dict(verts=rst['verts'], weight=round(rst['weight'], 3))
    Vd, Fd = arm_split(Vd, Fd, VW, VR, spec, log, key)
    barcol = []  # [(起始面, 结束面, sRGB)]
    for (p_, Gp, Fp), tg in zip(pgeo, ptg):
        tb_ = sum(len(Fb) for _, Fb, _ in p_.get('_bars', []))  # 补的棱柱算进这件的预算
        Vp, Fq = decimate(Gp, Fp, tg - tb_, log, key + '_' + p_['name'], p_.get('remesh'), fill=True)
        for Vb, Fb, col in p_.get('_bars', []):
            barcol.append((len(Fd) + len(Fq), len(Fd) + len(Fq) + len(Fb), col))
            Fq = np.vstack([Fq, Fb + len(Vp)])
            Vp = np.vstack([Vp, Vb])
        base = len(Vd)
        Vd = np.vstack([Vd, Vp])
        Fd = np.vstack([Fd, Fq + base])
        VW.extend([[(p_['bone'], 255)]] * len(Vp))
        VR.extend(['part_' + p_['name']] * len(Vp))
    FR = face_regions(Fd, VR)
    crg = spec.get('colour', {}).get('regions', {})  # 区域调色：{区域名或前缀*: grade}，先写的先匹配
    fg = [next((g_ for rr, g_ in crg.items() if _rmatch(FR[i], rr)), None) for i in range(len(Fd))] if crg else None
    cc = corner_colours(Vd, Fd, smp, spec.get('colour', {}).get('grade', {}), fg)
    if spec.get('colour', {}).get('paint'):
        cc = paint_out(Vd, Fd, cc, Wsrc, spec['colour']['paint'], log, key)
    gmask = glow_faces(Vd, Fd, cc, FR, spec, log, key, smp)
    for a_, b_, col in barcol:
        cc[a_:b_] = s2l(np.array(col, dtype=np.float64) / 255)
        gmask[a_:b_] = False
    # 刚性件的摆放修正（parts[i].turn：{pivot: 骨骼名或 [x, y, z] 米, rx, ry（度）, scale}）：颜色按原位置取好以后再挪，
    # 背篓往后仰、缩一点，兜帽在游戏镜头里才露得出来
    for p_, _, _ in pgeo:
        t = p_.get('turn')
        if not t:
            continue
        pv = np.array(f['src'][t['pivot']] if isinstance(t['pivot'], str) else t['pivot'], dtype=np.float64)
        sel = np.array([r == 'part_' + p_['name'] for r in VR])
        R = _rot([0, 1, 0], math.radians(t.get('ry', 0))) @ _rot([1, 0, 0], math.radians(t.get('rx', 0)))
        if t.get('rz'):
            # trader-v2：再绕 z 转（R = Ry · Rx · Rz，先转 z）。不给 rz 时和原来逐字节一样
            R = R @ _rot([0, 0, 1], math.radians(t['rz']))
        Vd = Vd.copy()
        Vd[sel] = (Vd[sel] - pv) @ R.T * t.get('scale', 1.0) + pv + np.array([0.0, t.get('dy', 0.0), t.get('dz', 0.0)])
        log.setdefault('turn', {})[key + '_' + p_['name']] = dict(verts=int(sel.sum()), **t)
    # parts[].glow_flat（可选，[k, at, xz]，或 [k, at, xz, y]：直接写压平以后的高度，at 不用）：这件的发光面压扁到原来高度的 k 倍，压到最低点和最高点之间 at（0–1）的地方，水平方向以中心放大 xz 倍（铺满炭盆）。炭堆的小尖在游戏镜头下只有一两个像素，会被描成几个黑点
    for p_, _, _ in pgeo:
        if p_.get('glow_flat') is None or not gmask.any():
            continue
        vs = np.unique(Fd[gmask])
        vs = vs[np.array([VR[v] == 'part_' + p_['name'] for v in vs])]
        Vd = Vd.copy()
        k_, at_, xz_ = p_['glow_flat'][:3]
        y0 = Vd[vs, 1].min() + (Vd[vs, 1].max() - Vd[vs, 1].min()) * at_
        yf = p_['glow_flat'][3] if len(p_['glow_flat']) > 3 else y0
        Vd[vs, 1] = yf + (Vd[vs, 1] - y0) * k_
        mid = 0.5 * (Vd[vs].min(axis=0) + Vd[vs].max(axis=0))
        Vd[np.ix_(vs, [0, 2])] = mid[[0, 2]] + (Vd[np.ix_(vs, [0, 2])] - mid[[0, 2]]) * xz_
        log.setdefault('glow_flat', {})[key + '_' + p_['name']] = int(len(vs))
    Vd, band_geo = head_fix(Vd, Fd, cc, VR, smp, spec, log, key)
    face_geo = band_geo + face_fix(Vd, Fd, cc, VW, spec, log, key)
    # 保边低通（spec.colour.smooth，可选）：在 face_fix 之后（暗条按原色找，眼睛位置不变），发光面不动
    cc = colour_smooth(Fd, cc, FR, spec, log, key, gmask)
    # 拳头烘进绑定姿态（颜色已经按没卷的位置取好了）
    Vd, src = bake_fist(Vd, VW, f, spec, log, key)
    # 顶点按（位置序号, 颜色）拆开：一角一色。pack.weld（0–255 的通道差）> 0 时，同一个位置上颜色差不超过它的角并成一个顶点
    #（颜色取这一组的平均，量化到 8 位）：只在真正的色块边界上拆开，文件小得多；= 0 时每个不同的颜色都单独一个顶点（16 位颜色）
    pk = spec.get('pack', {})
    tol = pk.get('weld', 0)
    bi = {n: i for i, (n, _) in enumerate(RB)}
    P, J, Wt, C, I = [], [], [], [], []
    groups = {}
    cidx = np.zeros((len(Fd), 3), dtype=np.int64)
    if tol > 0:
        corners = {}
        for fi, tri in enumerate(Fd):
            for k in range(3):
                corners.setdefault(int(tri[k]), []).append((fi, k))
        for v in sorted(corners):
            cl = []  # [(和, 个数, 成员)]
            for fi, k in corners[v]:
                c8 = cc[fi, k] * 255
                for g in cl:
                    if np.max(np.abs(g[0] / g[1] - c8)) <= tol:
                        g[0] += c8
                        g[1] += 1
                        g[2].append((fi, k))
                        break
                else:
                    cl.append([c8.copy(), 1, [(fi, k)]])
            for g in cl:
                idx = len(P)
                P.append(Vd[v])
                q = VW[v]
                J.append([bi[n] for n, _ in q] + [0] * (4 - len(q)))
                Wt.append([x / 255 for _, x in q] + [0.0] * (4 - len(q)))
                m = np.round(g[0] / g[1]) / 255
                C.append([m[0], m[1], m[2], 1.0])
                for fi, k in g[2]:
                    cidx[fi, k] = idx
        I = cidx.tolist()
    else:
        keymap = {}
        for fi, tri in enumerate(Fd):
            ids = []
            for k in range(3):
                v = int(tri[k])
                c = tuple(int(round(x * 65535)) for x in cc[fi, k])
                kk = (v, c)
                if kk not in keymap:
                    keymap[kk] = len(P)
                    P.append(Vd[v])
                    q = VW[v]
                    J.append([bi[n] for n, _ in q] + [0] * (4 - len(q)))
                    Wt.append([x / 255 for _, x in q] + [0.0] * (4 - len(q)))
                    C.append([c[0] / 65535, c[1] / 65535, c[2] / 65535, 1.0])
                ids.append(keymap[kk])
            I.append(ids)
    if face_geo:
        # 眼睛 / 眉毛的小片（全绑 Head，一片一色）接在网格后面
        hb = bi['Head']
        for gp, gi, gc in face_geo:
            base = len(P)
            for q in gp:
                P.append(np.array(q))
                J.append([hb, 0, 0, 0])
                Wt.append([1.0, 0.0, 0.0, 0.0])
                C.append([gc[0], gc[1], gc[2], 1.0])
            I.extend([[base + a, base + b, base + c] for a, b, c in gi])
    bones = [(n, p, tuple(float(x) for x in src[n])) for n, p in RB]
    path = os.path.join(out, '%s_%s_%s.glb' % (name, mode, key))
    prims = [dict(P=np.array(P), I=np.array(I), J=np.array(J), W=np.array(Wt), C=np.array(C), c8=tol > 0, mat=spec.get('mat', 'AIHero'), base=[1, 1, 1, 1], name=spec.get('mesh', 'ai_hero') + '_body')]
    if gmask.any():
        # 发光面单独一个图元（材质名 spec.glow_mat）：顶点按两个图元各自用到的重新编号
        I_ = np.array(I)
        nf = len(Fd)
        gm = np.concatenate([gmask, np.zeros(len(I_) - nf, dtype=bool)])  # 眼睛小片接在后面，不发光
        out_p = []
        for sel, mat, nm in ((~gm, spec.get('mat', 'AIHero'), '_body'), (gm, spec.get('glow_mat', 'AIGlow'), '_glow')):
            Ii = I_[sel]
            used = np.unique(Ii)
            rm_ = -np.ones(len(P), dtype=np.int64)
            rm_[used] = np.arange(len(used))
            pr0 = prims[0]
            out_p.append(dict(P=pr0['P'][used], I=rm_[Ii], J=pr0['J'][used], W=pr0['W'][used], C=pr0['C'][used], c8=tol > 0, mat=mat, base=[1, 1, 1, 1], name=spec.get('mesh', 'ai_hero') + nm))
        prims = out_p
    nbytes = glbw.write(path, prims, bones,
                        name=spec.get('mesh', 'ai_hero'), extras=dict(source=spec.get('lab', 'cinder ai3d-hero lab'), mode=mode, lod=key))
    cnt = {}
    for q in VW:
        for n, _ in q:
            cnt[n] = cnt.get(n, 0) + 1
    log.setdefault('export', {})[os.path.basename(path)] = dict(tris=int(len(Fd)), verts=len(P), bytes=nbytes, bones=len(bones),
                                                               verts_per_bone={k: cnt[k] for k in sorted(cnt)}, regions={r: VR.count(r) for r in sorted(set(VR))})
    log.setdefault('sha256', {})[os.path.basename(path)] = sha256(path)
    return path


def run(o):
    spec = o['spec']
    if not isinstance(spec, dict):
        with open(spec if os.path.isabs(spec) else os.path.join(ROOT, spec), encoding='utf-8') as fh:
            spec = json.load(fh)
    spec = json.loads(json.dumps(spec))
    src = o.get('src') or source_path(spec)
    out = o['out']
    os.makedirs(out, exist_ok=True)
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    set_rig(spec)
    log = dict(spec=spec, source_sha256=sha256(src), blender=bpy.app.version_string, numpy=np.__version__)
    d = load(src)
    # 脚本修形（头缩放 / 腿拉长 / 护膝压平）：按位置的变形，同一个函数也套到 UniRig 的权重网格上
    V0 = d['V']
    V2, shape_fn, shape_log = hf.predeform(d['V'], d['F'], spec)
    d['V'] = V2
    if shape_log:
        log['shape'] = shape_log
    if spec.get('fit_shaped'):
        # fit_shaped（可选）：修形以后那次对骨架用的 fit 覆盖项。fit 里写死的单位化高度（裆、肩）是按源网格量的，拉腿 / 缩头以后占比变了
        spec['fit'] = dict(spec.get('fit', {}), **spec['fit_shaped'])
    # fit_shaped（可选）：修形以后的对骨架覆盖值。spec.fit 里按位置给的值（elbow / hip_y / pivots……）是在原网格上量的，拉腿、缩头以后要换成修形后的位置
    if spec.get('fit_shaped'):
        spec_in = dict(spec)  # 来源记录里写原样的 spec
        spec['fit'] = dict(spec.get('fit', {}), **spec['fit_shaped'])
    name = spec.get('prefix', 'hero') + '_' + spec['name']
    rig = spec.get('rig', 'hero')
    # 刚性件（spec.parts：背篓、盾牌……）：从身子上切下来，单独减面、整件绑一根骨骼；对骨架、权重、UniRig 都只用身子。
    # 取色仍在整个源网格上取（full）
    full = d
    parts = []
    # parts[].glb（可选）：这件在源目录里有自己的 GLB（和身子同一坐标系、同一张贴图、同一套 UV，npc-smith-01 的背架），不用从身子上切。
    # 修形时整件只平移（按身子上 shift_y 那一高度的位移，单位化高度，缺省 0.72 = 胸口），不跟着拉伸；取色的源网格把它接在后面
    # drop：[[x0, x1, y0, y1, z0, z1], …]（这个 GLB 自己的坐标）重心落在里面的面不要；bars：减面后补上的脚本化棱柱（见 bar_mesh），换掉读不出来的细件
    ext = []
    bars, bars_shift = {}, {}
    for p_ in [q for q in spec.get('parts', []) if 'glb' in q]:
        gp_ = os.path.join(os.path.dirname(src), p_['glb'])
        e = load(gp_)
        if e['kind'] != 'tex' or full['kind'] != 'tex' or not np.array_equal(e['img'], full['img']):
            raise RuntimeError('parts.%s：%s 的贴图和身子的不是同一张' % (p_['name'], p_['glb']))
        ref = np.array([[0.0, V0[:, 1].min() + p_.get('shift_y', 0.72) * (V0[:, 1].max() - V0[:, 1].min()), 0.0]])
        sh_ = shape_fn(ref) - ref
        Ve = e['V'] + sh_
        ext.append((p_, Ve, e['F'], e['UV']))
        bars_shift[p_['name']] = sh_
        if p_.get('bars'):
            bars[p_['name']] = [bar_mesh(b, sh_) for b in p_['bars']]
        log.setdefault('part_files', {})[p_['name']] = dict(file=p_['glb'], sha256=sha256(gp_), source_tris=int(len(e['F'])))
    bodym, pm = hf.split_parts(d['V'], d['F'], dict(spec, parts=[q for q in spec.get('parts', []) if 'glb' not in q]))
    if pm:
        used = np.unique(d['F'][bodym])
        remap = -np.ones(len(d['V']), dtype=np.int64)
        remap[used] = np.arange(len(used))
        d = dict(d, V=d['V'][used], F=remap[d['F'][bodym]])
        if 'UV' in full:
            d['UV'] = full['UV'][bodym]
        if 'C' in full:
            d['C'] = full['C'][used]
        # 给 UniRig 的身子网格：源坐标、修形之前（权重网格读进来以后再套同一个修形）
        glbw.write_mesh(os.path.join(out, spec['name'] + '-body.glb'), V0[used], remap[full['F'][bodym]], name=spec['name'] + '_body')
        for p_, m in pm:
            pu = np.unique(full['F'][m])
            pr_ = -np.ones(len(full['V']), dtype=np.int64)
            pr_[pu] = np.arange(len(pu))
            parts.append((p_, full['V'][pu], pr_[full['F'][m]]))
        log['parts'] = {p_['name']: dict(bone=p_['bone'], source_tris=int(m.sum())) for p_, m in pm}
        log['parts_body_tris'] = int(bodym.sum())
    if ext:
        full = dict(full)
        for p_, Ve, Fe, UVe in ext:
            full['F'] = np.vstack([full['F'], Fe + len(full['V'])])
            full['V'] = np.vstack([full['V'], Ve])
            full['UV'] = np.concatenate([full['UV'], UVe])
            Cb = (Ve[Fe].mean(axis=1) - bars_shift[p_['name']])
            keep = np.ones(len(Fe), dtype=bool)
            for b in p_.get('drop', []):
                keep &= ~((Cb[:, 0] >= b[0]) & (Cb[:, 0] <= b[1]) & (Cb[:, 1] >= b[2]) & (Cb[:, 1] <= b[3]) & (Cb[:, 2] >= b[4]) & (Cb[:, 2] <= b[5]))
            parts.append((p_, Ve, Fe[keep]))
    f = hf.fit(d['V'], d['F'], spec)
    with open(os.path.join(out, spec['name'] + '-skeleton.txt'), 'w') as fh:
        fh.write(hf.skeleton_txt(f, spec['name'], rig=rig))
    with open(os.path.join(out, spec['name'] + '-skeleton-m.txt'), 'w') as fh:
        fh.write(hf.skeleton_txt(f, spec['name'], native=False, rig=rig))
    log['fit'] = dict(height=f['height'], scale=round(f['scale'], 6), offset=[round(float(x), 6) for x in f['offset']], crotch=round(f['lm']['crotch'], 5),
                      src={n: [round(float(x), 5) for x in f['src'][n]] for n, _ in RB},
                      thumb={s: f['lm'][s]['thumb_n'] for s in 'lr'}, wrist_t={s: round(f['lm'][s]['t_wr'] / f['lm'][s]['t_tip'], 4) for s in 'lr'})
    G = full['V'] * f['scale'] + f['offset']
    Wsrc, WF = f['W'], f['WF']
    regs, bands, kinds = source_weights(f, spec)
    log['regions'] = {r: regs.count(r) for r in sorted(set(regs))}
    smp = Sampler(G, full['F'], full)
    pgeo = []
    for p_, Vp, Fp in parts:
        bad = p_['bone'] not in RBN
        if bad:
            raise RuntimeError('parts.%s：骨骼 %s 不在这套骨架里' % (p_['name'], p_['bone']))
        if p_['name'] in bars:
            p_ = dict(p_, _bars=[(Vb * f['scale'] + f['offset'], Fb, col) for Vb, Fb, col in bars[p_['name']]])
        pgeo.append((p_, Vp * f['scale'] + f['offset'], Fp))
    mode = o.get('mode') or spec.get('weights', {}).get('mode', 'band')
    auto_src = None
    if mode == 'hybrid':
        wsrc = o.get('weights') or spec.get('weights', {}).get('glb')
        if wsrc and not os.path.isabs(wsrc):
            wsrc = os.path.join(src_root(), wsrc)
        if not wsrc:
            raise RuntimeError('hybrid 要权重 GLB（--weights 或 spec.weights.glb）')
        log['weights_sha256'] = sha256(wsrc)
        auto_src = load_weights(wsrc, f, shape_fn)
    tr = spec.get('tris', {})
    paths = []
    for key, tgt in (('hi', tr.get('hi', 10000)), ('lo', tr.get('lo', 7600))):
        paths.append(build_lod(key, tgt, Wsrc, WF, f, regs, bands, kinds, auto_src, mode, smp, spec, out, name, log, pgeo))
        print('AI_HERO_LOD', key, log['decimate'][key], flush=True)
    write_provenance(out, spec_in if spec.get('fit_shaped') else spec, src, mode, log, auto_src is not None and (o.get('weights') or spec.get('weights', {}).get('glb')))
    if o.get('ship'):
        # 上线的那一份：高 / 低两档复制成 <ship>/hero.glb、hero_lo.glb（tools/asset-sources.json 的 chars 包打成 aihero_hi / aihero_lo），来源记录一起放
        import shutil
        sd = o['ship'] if os.path.isabs(o['ship']) else os.path.join(ROOT, o['ship'])
        os.makedirs(sd, exist_ok=True)
        so = spec.get('ship')  # 敌人等：{files: {hi, lo}, ids: [...], comment}；没写就是主角那一份
        files = so['files'] if so else {'hi': 'hero.glb', 'lo': 'hero_lo.glb'}
        for key, fn in sorted(files.items()):
            shutil.copyfile(os.path.join(out, '%s_%s_%s.glb' % (name, mode, key)), os.path.join(sd, fn))
        with open(os.path.join(out, 'provenance-%s.json' % mode), encoding='utf-8') as fh:
            prov = json.load(fh)
        prov['_comment'] = so['comment'] if so else ('主角的 AI 生成外观（ai3d-hero，%s）的来源记录。源 GLB、概念图、UniRig 的权重 GLB 都不进仓库，只记 sha256（存放在私有的 cinder-ai-src）；'
                            'art/ai/hero_rig.py 按 art/ai/hero/%s.json 生成 hero.glb（高 / 中画质）和 hero_lo.glb（低画质的减面版），pack-assets 打进 js/assets/chars.js（aihero_hi / aihero_lo）；'
                            '没有源文件的机器上保留已提交的 GLB。' % (spec['name'], spec['name']))
        prov['ids'] = so['ids'] if so else ['chars/aihero_hi', 'chars/aihero_lo']
        prov['outputs'] = {fn: sha256(os.path.join(sd, fn)) for fn in sorted(files.values())}
        with open(os.path.join(sd, so.get('provenance', 'provenance.json') if so else 'provenance.json'), 'w', encoding='utf-8') as fh:
            json.dump(prov, fh, ensure_ascii=False, indent=1)
        log['ship'] = dict(dir=os.path.relpath(sd, ROOT), outputs=prov['outputs'])
    with open(os.path.join(out, 'build-%s.json' % mode), 'w', encoding='utf-8') as fh:
        json.dump(log, fh, ensure_ascii=False, indent=1, sort_keys=True)
    print('AI_HERO_OK', out, mode, flush=True)
    return log


def write_provenance(out, spec, src, mode, log, wsrc):
    """来源记录（golem.provenance.json 的格式）：源 GLB / 概念图 / UniRig 权重只记 sha256（不进仓库）；生成参数照抄源目录的 info.json；
    每种权重模式一份 provenance-<mode>.json"""
    sd = os.path.dirname(src)

    def js(path):
        try:
            with open(path, encoding='utf-8') as fh:
                return json.load(fh)
        except (OSError, ValueError):
            return None

    info = js(os.path.join(sd, 'info.json')) or {}
    gen = {k: info[k] for k in ('prompt', 'negative_prompt', 'seed', 'text_to_image', 'image_to_3d', 'target_faces', 'texture_size', 'comfyui_version', 'generated_at', 'comfyui', 'nodes', 'nvdiffrast', 'weight_sources') if k in info}
    cpath = os.path.join(sd, 'concept.png')
    rec = {
        '_comment': 'AI 主角试验（ai3d-hero，试验分支，不上线）的来源记录。源 GLB、概念图、UniRig 的权重 GLB 都不进仓库，只记 sha256（存放在私有的 cinder-ai-src）；'
                    'art/ai/hero_rig.py 按 art/ai/hero/%s.json 生成这里的 GLB。' % spec['name'],
        'source': dict(name=spec.get('source', {}).get('name'), file='models/%s/%s' % (spec.get('source', {}).get('name'), spec.get('source', {}).get('file', 'model.glb')),
                       sha256=log['source_sha256'], committed=False,
                       concept_image=dict(file='models/%s/concept.png' % spec.get('source', {}).get('name'), sha256=sha256(cpath) if os.path.exists(cpath) else None, committed=False, use='没有用（只用源 GLB 的反照率）')),
        # parts[].glb：单独一个文件的刚性件，只记 sha256，不进仓库
        **({'part_files': [dict(file='models/%s/%s' % (spec['source']['name'], v['file']), part=k, sha256=v['sha256'], committed=False) for k, v in sorted(log['part_files'].items())]} if log.get('part_files') else {}),
        # glow.mask：ai3d 随模型给的发光遮罩（同 UV 的灰度图），只记 sha256，不进仓库
        **({'glow_masks': [dict(file='models/%s/%s' % (spec['source']['name'], r['mask']), sha256=sha256(os.path.join(os.path.dirname(src), r['mask'])), committed=False,
                                use='发光面：面上采样点在遮罩里的平均值 ≥ %s' % r.get('thr', 0.5)) for r in (spec.get('glow') or []) if 'mask' in r]} if any('mask' in r for r in (spec.get('glow') or [])) else {}),
        'generation': gen,
        'licences': {
            'outputs': '组件的许可证都不限制生成物（见 cinder-ai-src/README.md 和 game-workspace notes/ai3d/licence-audit.md）；DINOv3 License 要求注明 Built with DINOv3',
            'tools_only': 'ComfyUI GPL-3.0、UniRig 内嵌的 michelangelo GPL-3.0 只在本地当工具跑，不随游戏分发',
        },
        'skinning': None,
        'processing': dict(tool='art/ai/hero_rig.py + art/ai/hero_fit.py + art/ai/glbw.py', blender=log.get('blender'), numpy=log.get('numpy'), mode=mode, spec=spec,
                           shape=log.get('shape'), fit=dict(height=log['fit']['height'], scale=log['fit']['scale'], offset=log['fit']['offset']),
                           decimate=log.get('decimate'), weights=log.get('weights'), coat=log.get('coat'), fist=log.get('fist')),
        'outputs': {k: v for k, v in sorted(log.get('sha256', {}).items()) if ('_%s_' % mode) in k},
        'resemblance': spec.get('resemblance', ''),
        'not_committed_note': '概念图 concept.png、源 GLB、UniRig 的权重 GLB 只在私有的 cinder-ai-src 里',
    }
    if wsrc:
        ri = js(os.path.join(os.path.dirname(os.path.join(src_root(), wsrc) if not os.path.isabs(wsrc) else wsrc), 'info.json')) or {}
        rec['skinning'] = dict(file=wsrc if not os.path.isabs(wsrc) else os.path.relpath(wsrc, src_root()), sha256=log.get('weights_sha256'), committed=False,
                               **{k: ri[k] for k in ('tool', 'unirig', 'weights', 'params') if k in ri})
    with open(os.path.join(out, 'provenance-%s.json' % mode), 'w', encoding='utf-8') as fh:
        json.dump(rec, fh, ensure_ascii=False, indent=1)


def src_root():
    return os.environ.get('CA_AI_ROOT', os.path.join(os.path.expanduser('~'), 'dev', 'cinder-ai-src'))


def source_path(spec):
    return os.path.join(src_root(), 'models', spec['source']['name'], spec['source']['file'])


def main():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    o = {a[i][2:]: a[i + 1] for i in range(0, len(a) - 1, 2) if a[i].startswith('--')}
    run(o)


if __name__ == '__main__':
    main()
