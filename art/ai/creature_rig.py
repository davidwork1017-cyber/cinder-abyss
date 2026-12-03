# 非人形的 AI 生成小怪（monsters-ai：冰壳蟾、雷鬣、熔岩蠕虫）：整块源网格 → 骨架（spec 里给的枢轴，可按附近的网格贴一下）
# → 整身减面（高 / 低两档）→ 权重按「到骨段的距离」算（每根骨骼一段：枢轴 → 第一个子骨骼 / tail 点），各骨骼只管 mask 里的那一块，
# 每顶点最多 top 根、按 1 / 距离^power 分 → 一角一色（在源网格上取色，和 hero_rig 同一套取色、调色、发光面）→ 游戏端 cParse 读得懂的带蒙皮 GLB。
# 不用 UniRig（简报：脚本权重；四足的腿在源网格里本来就是分开的柱子，蠕虫按身体中线的骨链）。
# 无头 Blender（只用它的减面和最近点查询）：
#   blender -b --factory-startup --python-exit-code 1 --python art/ai/creature_rig.py -- --spec art/ai/enemy/<名>.json --out <目录> [--src <model.glb>] [--ship <目录>]
# spec：
#   source / tris {hi, lo} / height（米，源网格按包围盒缩放到这个高度，底面 y = 0，水平居中）/ yaw（度，先绕 y 转，让头朝 +z）
#   bones：[[名字, 父骨骼或 null, [x, y, z]（单位化坐标：高 = 1）, 选项]]，选项 {tail: [x, y, z]（末端骨骼的段尾）, snap: r（枢轴的 x / z 挪到
#          这一高度 ±0.02、半径 r 里的网格中心）, mask: [[x0, x1, y0, y1, z0, z1], ...]（这根骨骼只管这里面的顶点，单位化坐标）}
#   skin：{power（缺省 4）, top（缺省 3）}
#   flatten（可选，盘成坡道的源网格压平到地上，abyss_worm08）：{path: [[关节名, [x, y, z]], …]（单位化坐标，尾尖 → 头尖，身体中线）,
#          head: {box: [x0, x1, y0, y1, z0, z1], from: 关节名, keep: 关节名}, ease: 0.22}：每个顶点取到中线最近点的弧长参数 t，往下挪
#          centre(t) − target(t)；target = 这一段身体截面的半径（贴地），keep 关节之前 ease（占全长的比例）那一段渐变回原高度，keep 之后整个头不动。
#          head.box 里的顶点只认 from 以后的中线段、box 外的只认 from 以前的（头悬在尾巴上方，下巴底下那圈身体不会被算成头）。骨骼枢轴同样挪
#   colour / glow / mat / glow_mat：同 hero_rig（区域名是顶点权重最大的骨骼名）
# 产物：<名>_hi.glb / <名>_lo.glb、build.json、provenance-scripted.json（--ship 时复制成 provenance.json）
import json
import os
import sys

AI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AI)
sys.dont_write_bytecode = True

import numpy as np  # noqa: E402

import glbw  # noqa: E402
import hero_fit as hf  # noqa: E402
import hero_rig as hr  # noqa: E402
from prop_rig import _yaw  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(AI))


def _in(P, boxes):
    m = np.zeros(len(P), dtype=bool)
    for b in boxes:
        m |= (P[:, 0] >= b[0]) & (P[:, 0] <= b[1]) & (P[:, 1] >= b[2]) & (P[:, 1] <= b[3]) & (P[:, 2] >= b[4]) & (P[:, 2] <= b[5])
    return m


def seg_dist(P, a, b):
    d = b - a
    L = float(d @ d)
    t = np.clip(((P - a) @ d) / L, 0, 1) if L > 1e-12 else np.zeros(len(P))
    return np.linalg.norm(P - (a + t[:, None] * d), axis=1)


def _smooth(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def make_flatten(U, fl, log):
    """spec.flatten：返回 (压平后的单位化坐标, 同一变换作用到任意点上的函数)。纯 numpy、确定性"""
    names = [p[0] for p in fl['path']]
    P = np.array([p[1] for p in fl['path']], dtype=np.float64)
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
    Lt = np.r_[0.0, np.cumsum(seg)] / seg.sum()
    hd = fl['head']
    sh = names.index(hd['from'])
    th = Lt[names.index(hd['keep'])]
    ease = fl.get('ease', 0.15)
    b = hd['box']

    def project(X):
        inh = (X[:, 0] >= b[0]) & (X[:, 0] <= b[1]) & (X[:, 1] >= b[2]) & (X[:, 1] <= b[3]) & (X[:, 2] >= b[4]) & (X[:, 2] <= b[5])
        best = np.full(len(X), np.inf)
        T = np.zeros(len(X))
        cy = np.zeros(len(X))
        for k in range(len(P) - 1):
            a, d = P[k], P[k + 1] - P[k]
            u = np.clip(((X - a) @ d) / (d @ d), 0, 1)
            q = a + u[:, None] * d
            dist = np.linalg.norm(X - q, axis=1)
            dist[inh != (k >= sh)] = np.inf
            m = dist < best
            best[m], T[m], cy[m] = dist[m], Lt[k] + u[m] * (Lt[k + 1] - Lt[k]), q[m, 1]
        return T, cy, best, inh

    T, cy, D, inh = project(U)
    nb = fl.get('bins', 50)
    tb = np.minimum((T * nb).astype(int), nb - 1)
    r = np.array([np.median(D[tb == k]) if (tb == k).sum() > 20 else np.nan for k in range(nb)])
    ok = ~np.isnan(r)
    r = np.interp(np.arange(nb), np.where(ok)[0], r[ok])
    r = np.convolve(np.r_[r[:2][::-1], r, r[-2:][::-1]], np.ones(5) / 5, 'valid')
    tc = (np.arange(nb) + 0.5) / nb

    def dy(t, c):
        return (c - np.interp(t, tc, r)) * (1 - _smooth((t - (th - ease)) / ease))

    Uf = U.copy()
    Uf[:, 1] -= dy(T, cy)
    y0 = Uf[:, 1].min()
    Uf[:, 1] -= y0

    def apply(X):
        X = np.atleast_2d(np.asarray(X, dtype=np.float64)).copy()
        t, c, _, _ = project(X)
        X[:, 1] -= dy(t, c) + y0
        return X

    log['flatten'] = dict(head_verts=int(inh.sum()), radius=[round(float(x), 4) for x in r[::5]], height=round(float(Uf[:, 1].max()), 4), ease=ease)
    return Uf, apply


def fit_bones(U, spec, log):
    """单位化坐标的枢轴（snap 的按附近网格挪一下）和每根骨骼的段尾"""
    piv, par, opt = {}, {}, {}
    for b in spec['bones']:
        n, p, xyz = b[0], b[1], np.array(b[2], dtype=np.float64)
        o = b[3] if len(b) > 3 else {}
        if o.get('snap'):
            m = (np.abs(U[:, 1] - xyz[1]) < 0.02) & (np.hypot(U[:, 0] - xyz[0], U[:, 2] - xyz[2]) < o['snap'])
            if m.sum() > 6:
                c = U[m].mean(axis=0)
                xyz = np.array([c[0], xyz[1], c[2]])
        piv[n], par[n], opt[n] = xyz, p, o
    tail = {}
    for n in piv:
        kids = [k for k in piv if par[k] == n]
        tail[n] = np.array(opt[n]['tail'], dtype=np.float64) if 'tail' in opt[n] else (piv[kids[0]] if kids else piv[n] + np.array([0, 0.02, 0]))
    log['bones'] = {n: [round(float(x), 4) for x in piv[n]] for n in piv}
    return piv, par, opt, tail


def skin(Pu, piv, par, opt, tail, spec):
    """每个顶点（单位化坐标）：mask 允许的骨骼里按到骨段的距离分权重"""
    sk = spec.get('skin', {})
    pw, top = sk.get('power', 4), sk.get('top', 3)
    names = list(piv)
    D = np.full((len(Pu), len(names)), np.inf)
    for j, n in enumerate(names):
        d = seg_dist(Pu, piv[n], tail[n])
        if opt[n].get('mask'):
            d[~_in(Pu, opt[n]['mask'])] = np.inf
        D[:, j] = d
    out = []
    for i in range(len(Pu)):
        row = D[i]
        idx = np.argsort(row, kind='stable')[:top]
        idx = [k for k in idx if np.isfinite(row[k])]
        if not idx:
            idx = [int(np.argmin(np.where(np.isfinite(row), row, 1e9)))]
            out.append({names[idx[0]]: 1.0})
            continue
        w = np.array([1.0 / (row[k] + 0.004) ** pw for k in idx])
        w /= w.sum()
        out.append({names[k]: float(x) for k, x in zip(idx, w) if x > 0.01})
    return out


def build(spec, src, out, log):
    d = hr.load(src)
    V = _yaw(d['V'], spec.get('yaw', 0.0))
    U = hf.unit_frame(V)
    flat = None
    if spec.get('flatten'):
        U, flat = make_flatten(U, spec['flatten'], log)
    H = spec.get('height', 1.5)
    G = U * H
    smp = hr.Sampler(G, d['F'], d)
    piv, par, opt, tail = fit_bones(U, spec, log)
    if flat is not None:
        # 枢轴和段尾是按压平前的源网格写的（中线上的关节），跟着网格一起挪
        # 不在中线上的骨骼（origin 这种根）写 flat: false，不挪
        piv = {n: flat(v)[0] if opt[n].get('flat', True) else v for n, v in piv.items()}
        tail = {n: flat(v)[0] if opt[n].get('flat', True) else v for n, v in tail.items()}
        log['bones'] = {n: [round(float(x), 4) for x in piv[n]] for n in piv}
    names = list(piv)
    bones = [(n, par[n], tuple(float(x) * H for x in piv[n])) for n in names]
    bi = {n: i for i, n in enumerate(names)}
    inv, WF, W0 = hf.weld(G, d['F'])
    keep = (WF[:, 0] != WF[:, 1]) & (WF[:, 1] != WF[:, 2]) & (WF[:, 0] != WF[:, 2])
    WF = WF[keep]
    paths = {}
    for key in ('hi', 'lo'):
        Vd, Fd = hr.decimate(W0, WF, int(spec['tris'][key]), log, key)
        VWd = skin(Vd / H, piv, par, opt, tail, spec)
        VW = [hr.quant4(w) for w in VWd]
        VR = [q[0][0] for q in VW]
        FR = hr.face_regions(Fd, VR)
        crg = spec.get('colour', {}).get('regions', {})
        fg = [next((g_ for rr, g_ in crg.items() if hr._rmatch(FR[i], rr)), None) for i in range(len(Fd))] if crg else None
        cc = hr.corner_colours(Vd, Fd, smp, spec.get('colour', {}).get('grade', {}), fg)
        gmask = hr.glow_faces(Vd, Fd, cc, FR, spec, log, key, smp)
        prims = []
        for sel, mat, nm in ((~gmask, spec.get('mat', 'AIMob'), '_body'), (gmask, spec.get('glow_mat', 'AIGlow'), '_glow')):
            if not sel.any():
                continue
            src_, col, I = hr.weld_corners(Fd, cc, spec.get('pack', {}).get('weld', 8), sel)
            P = Vd[src_]
            J = [[bi[n] for n, _ in VW[v]] + [0] * (4 - len(VW[v])) for v in src_]
            Wt = [[x / 255 for _, x in VW[v]] + [0.0] * (4 - len(VW[v])) for v in src_]
            C = np.concatenate([col, np.ones((len(col), 1))], axis=1)
            prims.append(dict(P=np.array(P), I=np.array(I), J=np.array(J), W=np.array(Wt), C=np.array(C), c8=True, mat=mat, base=[1, 1, 1, 1], name=spec.get('mesh', 'ai_creature') + nm))
        path = os.path.join(out, '%s_%s.glb' % (spec['name'], key))
        nbytes = glbw.write(path, prims, bones, name=spec.get('mesh', 'ai_creature'), extras=dict(source=spec.get('lab', 'cinder'), lod=key))
        cnt = {}
        for q in VW:
            cnt[q[0][0]] = cnt.get(q[0][0], 0) + 1
        log.setdefault('export', {})[os.path.basename(path)] = dict(tris=int(len(Fd)), bytes=nbytes, bones=len(bones), glow_faces=int(gmask.sum()), dominant=cnt)
        log.setdefault('sha256', {})[os.path.basename(path)] = hr.sha256(path)
        paths[key] = path
        print('AI_CREATURE_LOD', key, len(Fd), flush=True)
    return paths


def run(o):
    spec = o['spec']
    if not isinstance(spec, dict):
        with open(spec if os.path.isabs(spec) else os.path.join(ROOT, spec), encoding='utf-8') as fh:
            spec = json.load(fh)
    src = o.get('src') or hr.source_path(spec)
    out = o['out']
    os.makedirs(out, exist_ok=True)
    import bpy
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    log = dict(spec=spec, source_sha256=hr.sha256(src), blender=bpy.app.version_string, numpy=np.__version__)
    if spec.get('source', {}).get('sha256') and spec['source']['sha256'] != log['source_sha256']:
        raise RuntimeError('源 GLB 的 sha256 和参数里记的对不上')
    paths = build(spec, src, out, log)
    log['fit'] = dict(height=spec.get('height', 1.5), scale=None, offset=None)
    hr.write_provenance(out, spec, src, 'scripted', log, None)
    pf = os.path.join(out, 'provenance-scripted.json')
    with open(pf, encoding='utf-8') as fh:
        prov = json.load(fh)
    prov['processing'] = dict(tool='art/ai/creature_rig.py + art/ai/hero_rig.py（减面、取色、发光面）+ art/ai/glbw.py', blender=log['blender'], numpy=log['numpy'], spec=spec,
                              bones=log.get('bones'), decimate=log.get('decimate'), glow=log.get('glow'))
    prov['skinning'] = '脚本权重：到骨段的距离（每根骨骼只管 mask 里的那一块），不用 UniRig'
    prov['outputs'] = {os.path.basename(p): log['sha256'][os.path.basename(p)] for p in paths.values()}
    if o.get('ship'):
        import shutil
        sd = o['ship'] if os.path.isabs(o['ship']) else os.path.join(ROOT, o['ship'])
        os.makedirs(sd, exist_ok=True)
        so = spec['ship']
        for key, fn in sorted(so['files'].items()):
            shutil.copyfile(paths[key], os.path.join(sd, fn))
        prov['_comment'] = so['comment']
        prov['ids'] = so['ids']
        prov['outputs'] = {fn: hr.sha256(os.path.join(sd, fn)) for fn in sorted(so['files'].values())}
        with open(os.path.join(sd, so.get('provenance', 'provenance.json')), 'w', encoding='utf-8') as fh:
            json.dump(prov, fh, ensure_ascii=False, indent=1)
        log['ship'] = dict(dir=os.path.relpath(sd, ROOT), outputs=prov['outputs'])
    with open(os.path.join(out, 'build.json'), 'w', encoding='utf-8') as fh:
        json.dump(log, fh, ensure_ascii=False, indent=1, sort_keys=True)
    print('AI_CREATURE_OK', out, flush=True)


def main():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    o = {a[i][2:]: a[i + 1] for i in range(0, len(a) - 1, 2) if a[i].startswith('--')}
    run(o)


if __name__ == '__main__':
    main()
