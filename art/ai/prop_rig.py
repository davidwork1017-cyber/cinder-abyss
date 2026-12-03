# 刚性机关怪（monsters-ai：铜壳哨兵）：AI 生成的整块源网格 → 按包围盒切成几件，每件整块绑一根骨骼（底座 / 炮塔 / 两门炮 / 顶上的晶体）
# → 每件单独减面（高 / 低两档）→ 一角一色（在源网格上取色，和 hero_rig 同一套取色、调色、发光面）→ 游戏端 cParse 读得懂的带蒙皮 GLB。
# 不用 UniRig：每个顶点只有一根骨骼。可以把某件绕枢轴转一下再导出（源模型的炮口朝两侧，转到朝前）。
# 无头 Blender（只用它的减面和最近点查询）：
#   blender -b --factory-startup --python-exit-code 1 --python art/ai/prop_rig.py -- --spec art/ai/enemy/<名>.json --out <目录> [--src <model.glb>] [--ship <目录>]
# spec：
#   source / tris {hi, lo}（整件的上限）/ height（米，源网格按包围盒缩放到这个高度，底面 y = 0，水平居中）/ yaw（度，整体先绕 y 转）
#   parts：[{name, bone, box: [[x0, x1, y0, y1, z0, z1], ...]（单位化坐标，同 hero_fit.split_parts）, not, tris {hi, lo}, turn: {pivot: [x, y, z]（米）, yaw（度）}}]，
#          先写的先挑，剩下的面归 rest（{bone, tris}）
#   bones：[[名字, 父骨骼或 null, [x, y, z]（米）], ...]（父骨骼先出现）
#   colour：{grade, regions: {件名: grade}}，glow：同 hero_rig（区域名是 part_<件名>）
# 产物：<名>_hi.glb / <名>_lo.glb、build.json、provenance.json（--ship 时复制到 <ship>/）
import hashlib
import json
import math
import os
import sys

AI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AI)
sys.dont_write_bytecode = True

import numpy as np  # noqa: E402

import glbw  # noqa: E402
import hero_fit as hf  # noqa: E402
import hero_rig as hr  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(AI))


def _yaw(P, deg, pivot=(0.0, 0.0, 0.0)):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    R = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    pv = np.asarray(pivot, dtype=np.float64)
    return (np.asarray(P, dtype=np.float64) - pv) @ R.T + pv


def build(spec, src, out, log):
    d = hr.load(src)
    V = _yaw(d['V'], spec.get('yaw', 0.0))
    U = hf.unit_frame(V)
    H = spec.get('height', 1.9)
    G = U * H  # 米：底面 y = 0、水平按包围盒居中
    smp = hr.Sampler(G, d['F'], d)
    body, pm = hf.split_parts(V, d['F'], spec)
    parts = [(p, m) for p, m in pm] + [(dict(spec['rest'], name='rest'), body)]
    log['parts'] = {p['name']: dict(bone=p['bone'], source_tris=int(m.sum())) for p, m in parts}
    bones = [(n, p, tuple(float(x) for x in xyz)) for n, p, xyz in spec['bones']]
    bi = {n: i for i, (n, _, _) in enumerate(bones)}
    paths = {}
    for key in ('hi', 'lo'):
        Vs, Fs, VW, VR = [], [], [], []
        base = 0
        for p, m in parts:
            if not m.any():
                raise RuntimeError('parts.%s 一个面也没挑到' % p['name'])
            if p['bone'] not in bi:
                raise RuntimeError('parts.%s：骨骼 %s 不在 bones 里' % (p['name'], p['bone']))
            used = np.unique(d['F'][m])
            rm = -np.ones(len(G), dtype=np.int64)
            rm[used] = np.arange(len(used))
            Vp, Fq = hr.decimate(G[used], rm[d['F'][m]], int(p['tris'][key]), log, key + '_' + p['name'], p.get('remesh'), fill=True)
            Vs.append(Vp)
            Fs.append(Fq + base)
            VW.extend([[(p['bone'], 255)]] * len(Vp))
            VR.extend(['part_' + p['name']] * len(Vp))
            base += len(Vp)
        Vd, Fd = np.vstack(Vs), np.vstack(Fs)
        if len(Fd) > spec['tris'][key]:
            raise RuntimeError('%s 档 %d 个三角形，超过 %d' % (key, len(Fd), spec['tris'][key]))
        # 颜色在转动之前取（源网格上的位置）
        FR = hr.face_regions(Fd, VR)
        crg = spec.get('colour', {}).get('regions', {})
        fg = [crg.get(r[5:]) for r in FR] if crg else None
        cc = hr.corner_colours(Vd, Fd, smp, spec.get('colour', {}).get('grade', {}), fg)
        gmask = hr.glow_faces(Vd, Fd, cc, FR, spec, log, key, smp)
        # 转动：整件绕枢轴转（炮口朝前）
        Vd = Vd.copy()
        for p, _ in parts:
            t = p.get('turn')
            if t:
                sel = np.array([r == 'part_' + p['name'] for r in VR])
                b0 = Vd[sel].min(0), Vd[sel].max(0)
                Vd[sel] = _yaw(Vd[sel], t['yaw'], t['pivot'])
                print('AI_PROP_TURN', p['name'], int(sel.sum()), np.round(b0, 2).tolist(), np.round([Vd[sel].min(0), Vd[sel].max(0)], 2).tolist(), flush=True)
        # 一角一色：同一个位置上颜色相同的角并成一个顶点（8 位颜色），发光面单独一个图元
        prims = []
        for sel, mat, nm in ((~gmask, spec.get('mat', 'AIMob'), '_body'), (gmask, spec.get('glow_mat', 'AIGlow'), '_glow')):
            if not sel.any():
                continue
            src_, col, I = hr.weld_corners(Fd, cc, spec.get('pack', {}).get('weld', 8), sel)
            P = Vd[src_]
            J = [[bi[VW[v][0][0]], 0, 0, 0] for v in src_]
            Wt = [[1.0, 0.0, 0.0, 0.0] for v in src_]
            C = np.concatenate([col, np.ones((len(col), 1))], axis=1)
            prims.append(dict(P=np.array(P), I=np.array(I), J=np.array(J), W=np.array(Wt), C=np.array(C), c8=True, mat=mat, base=[1, 1, 1, 1], name=spec.get('mesh', 'ai_prop') + nm))
        path = os.path.join(out, '%s_%s.glb' % (spec['name'], key))
        nbytes = glbw.write(path, prims, bones, name=spec.get('mesh', 'ai_prop'), extras=dict(source=spec.get('lab', 'cinder'), lod=key))
        log.setdefault('export', {})[os.path.basename(path)] = dict(tris=int(len(Fd)), bytes=nbytes, bones=len(bones), glow_faces=int(gmask.sum()))
        log.setdefault('sha256', {})[os.path.basename(path)] = hr.sha256(path)
        paths[key] = path
        print('AI_PROP_LOD', key, len(Fd), flush=True)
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
    # 来源记录：和 hero_rig 同一个格式（没有 UniRig：skinning 为空）
    log['fit'] = dict(height=spec.get('height', 1.9), scale=None, offset=None)
    hr.write_provenance(out, spec, src, 'rigid', log, None)
    pf = os.path.join(out, 'provenance-rigid.json')
    with open(pf, encoding='utf-8') as fh:
        prov = json.load(fh)
    prov['processing'] = dict(tool='art/ai/prop_rig.py + art/ai/hero_rig.py（减面、取色、发光面）+ art/ai/glbw.py', blender=log['blender'], numpy=log['numpy'], spec=spec,
                              decimate=log.get('decimate'), parts=log.get('parts'), glow=log.get('glow'))
    prov['skinning'] = '刚性：每个顶点整块绑一根骨骼（不用 UniRig）'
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
    print('AI_PROP_OK', out, flush=True)


def main():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    o = {a[i][2:]: a[i + 1] for i in range(0, len(a) - 1, 2) if a[i].startswith('--')}
    run(o)


if __name__ == '__main__':
    main()
