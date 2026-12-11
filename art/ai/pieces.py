# AI 生成的技能件（ai3d-skills）：把源 GLB 处理成形状批 / 刻式件 / 投射物零件用的小网格（几十到一百多个三角形，没有贴图），
# 写进 js/assets/skill-pieces.js（经典脚本，同步加载，js/vfx.js 和 js/world.js 建几何体时读 window.CA_SKILL_PIECES）。
# 和布景件（art/ai/importer.py）共用导入 / 去碎块 / 减面；不同的是：
#   - 每个输出件有自己的「坐标约定」（被顶替的旧几何体是怎么摆的：底在 y = 0 尖朝上、中心在原点、长轴沿 +z ……）；
#   - 减面狠得多（按件的预算），一面一色：颜色从源模型的反照率贴图里按面取（低模面上取 4 个点，BVH 找高模上最近的点，插值 UV 取色）；
#   - 按输出的用法烘成三种之一：tone（形状批的色阶：暗边 0 / 主色 0.26–0.74 带明暗 / 亮面 1），shade（刻式件：每面一个明暗倍数，光照仍由着色器算），
#     color（投射物零件：每面的线性 RGB，游戏端再照旧烘一遍朝向明暗）。
# 输入：art/ai/pieces.json 列出要处理的来源记录（assets/ai/skill-<件>/provenance.json，processing.outputs 是输出件的参数）；源 GLB 在 CA_AI_INBOX/<name>/model.glb（不进仓库）。
# 直接跑：blender -b --factory-startup --python-exit-code 1 --python art/ai/pieces.py -- [--out js/assets/skill-pieces.js] [--stats 文件]
# 确定性：不用随机数；减面、BVH、取色都是固定算法，同一个 Blender 版本重复构建逐字节相同。
import hashlib
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True

import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Euler, Matrix, Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

from ai import importer  # noqa: E402

ROOT = importer.ROOT


def argv():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    return {a[i][2:]: a[i + 1] for i in range(0, len(a) - 1, 2) if a[i].startswith('--')}


def _pca_align(bm):
    """主轴（顶点分布最长的方向）转到 +Z，尖的那头朝上（两头各取 12% 的顶点，横向散得小的那头算尖）"""
    P = np.array([tuple(v.co) for v in bm.verts], dtype=np.float64)
    c = P.mean(axis=0)
    ax = np.linalg.svd(P - c, full_matrices=False)[2][0]
    q = Vector(ax.tolist()).rotation_difference(Vector((0, 0, 1)))
    bmesh.ops.transform(bm, matrix=q.to_matrix().to_4x4(), verts=list(bm.verts))
    P = np.array([tuple(v.co) for v in bm.verts], dtype=np.float64)
    z0, z1 = P[:, 2].min(), P[:, 2].max()
    def spread(sel):
        Q = P[sel][:, :2]
        return float(np.sqrt(((Q - Q.mean(axis=0)) ** 2).sum(axis=1).mean())) if len(Q) else 0.0
    top, bot = spread(P[:, 2] > z1 - 0.12 * (z1 - z0)), spread(P[:, 2] < z0 + 0.12 * (z1 - z0))
    if top > bot:
        bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.pi, 4, 'X'), verts=list(bm.verts))


def _plate_align(bm, px, o):
    """板状件（scorch-wave 的翻起地壳：源模型是竖着放的板）：最薄的方向（顶点分布最短的主轴）转到 +Z，偏暖的那一面（熔岩照亮的底面）朝下；
    o = {k, min}：暖色判据（线性反照率 R > k·B 且 R > min）"""
    P = np.array([tuple(v.co) for v in bm.verts], dtype=np.float64)
    ax = np.linalg.svd(P - P.mean(axis=0), full_matrices=False)[2][2]
    q = Vector(ax.tolist()).rotation_difference(Vector((0, 0, 1)))
    bmesh.ops.transform(bm, matrix=q.to_matrix().to_4x4(), verts=list(bm.verts))
    bm.normal_update()
    uvl = bm.loops.layers.uv.active
    nz = 0.0
    for f in bm.faces:
        uv = sum((np.array(tuple(l[uvl].uv), dtype=np.float64) for l in f.loops)) / len(f.loops)
        uv[1] = 1.0 - uv[1]
        c = importer.s2l(importer._sample(px, uv[None, :])[0].astype(np.float64))
        if c[0] > o.get('k', 1.4) * c[2] and c[0] > o.get('min', 0.04):
            nz += f.normal.z * f.calc_area()
    if nz > 0:
        bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.pi, 4, 'X'), verts=list(bm.verts))
    print('CA_PIECE_PLATE', 'warm_nz', round(nz, 5), 'flipped', nz > 0, flush=True)


def _to_three(bm):
    """Blender（Z 朝上）→ three（Y 朝上）：(x, y, z) → (x, z, -y)"""
    bmesh.ops.transform(bm, matrix=Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1))), verts=list(bm.verts))


def _fit(bm, fit):
    """按输出件的坐标约定摆放（three 坐标）：
    base：底在 y = 0、高 1（h 可改），水平包围盒中心在 y 轴上，离 y 轴最远的点在半径 r 处（xz 一起缩放）；
    center：包围盒中心在原点，长轴（axis：y / z）半长 half_long，横向离长轴最远的点在 r 处；
    span：长轴（axis）从 lo 到 hi，横向最远 r。"""
    vs = list(bm.verts)
    P = np.array([tuple(v.co) for v in vs], dtype=np.float64)
    lo, hi = P.min(axis=0), P.max(axis=0)
    mode = fit['mode']
    ai = {'x': 0, 'y': 1, 'z': 2}[fit.get('axis', 'y')]
    oth = [i for i in range(3) if i != ai]
    ctr = (lo + hi) / 2
    Q = P - ctr
    rad = float(np.sqrt((Q[:, oth] ** 2).sum(axis=1)).max())
    L = hi[ai] - lo[ai]
    if mode == 'base':
        a0, a1 = -fit.get('sink', 0.0), fit.get('h', 1.0)  # sink：底下埋进地里的那一截（尖底的冰晶），按总高的比例
    elif mode == 'center':
        a0, a1 = -fit['half_long'], fit['half_long']
    else:
        a0, a1 = fit['lo'], fit['hi']
    sa = (a1 - a0) / L
    sr = sa if fit.get('keep_aspect') else fit['r'] / rad  # keep_aspect：横向和长轴同一个比例（不压扁 / 不拉宽，r 不用）
    S = np.ones(3)
    S[ai] = sa
    S[oth] = sr
    out = np.empty_like(P)
    for i in range(3):
        if i == ai:
            out[:, i] = a0 + (P[:, i] - lo[i]) * sa
        else:
            out[:, i] = (P[:, i] - ctr[i]) * sr
    if fit.get('pivot_y'):  # 原点放在底盘（y 低于总高这个比例的那一截）的中心，不是整件包围盒的中心（炮管往前伸的炮台要绕底盘转）
        low = out[out[:, 1] < a0 + (a1 - a0) * fit['pivot_y']]
        for i in oth:
            out[:, i] -= (low[:, i].min() + low[:, i].max()) / 2
    for v, p in zip(vs, out):
        v.co = Vector(p.tolist())
    return dict(scale_long=round(float(sa), 5), scale_r=round(float(sr), 5))


def _cut(bm, spec):
    """去掉一段（例如电桩源模型顶上悬空的球：刻式件另画发光的球）：z_above（Blender 坐标、摆正后、占总高的比例）以上整块岛删掉"""
    za = spec.get('drop_islands_above')
    if za is None:
        return 0
    zs = [v.co.z for v in bm.verts]
    z0, z1 = min(zs), max(zs)
    cut = z0 + za * (z1 - z0)
    drop = []
    for isl in importer._islands(bm):
        vs = {v for f in isl for v in f.verts}
        if min(v.co.z for v in vs) > cut:
            drop.extend(isl)
    if drop:
        bmesh.ops.delete(bm, geom=drop, context='FACES')
        loose = [v for v in bm.verts if not v.link_faces]
        if loose:
            bmesh.ops.delete(bm, geom=loose, context='VERTS')
    return len(drop)


def _face_colors(low, hi_bm, hi_uv, px):
    """低模每个面：面内 4 个点（重心 + 三个偏向角的点）→ 高模上最近的点 → 插值 UV → 反照率（线性，平均）"""
    bvh = BVHTree.FromBMesh(hi_bm)
    hi_bm.faces.ensure_lookup_table()
    W4 = [(1 / 3, 1 / 3, 1 / 3), (0.6, 0.2, 0.2), (0.2, 0.6, 0.2), (0.2, 0.2, 0.6)]
    out = []
    for tri in low:
        acc = np.zeros(3)
        for w in W4:
            p = tri[0] * w[0] + tri[1] * w[1] + tri[2] * w[2]
            loc, _n, fi, _d = bvh.find_nearest(Vector(p.tolist()))
            f = hi_bm.faces[fi]
            a, b, c = [l.vert.co for l in f.loops]
            uva, uvb, uvc = hi_uv[fi]
            # 重心坐标
            v0, v1, v2 = b - a, c - a, loc - a
            d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
            den = d00 * d11 - d01 * d01 or 1e-12
            bv = (d11 * d20 - d01 * d21) / den
            bw = (d00 * d21 - d01 * d20) / den
            bu = 1 - bv - bw
            uv = uva * bu + uvb * bv + uvc * bw
            acc += importer.s2l(importer._sample(px, uv[None, :])[0].astype(np.float64))
        out.append(acc / len(W4))
    return np.array(out)


def _normals(low):
    n = np.cross(low[:, 1] - low[:, 0], low[:, 2] - low[:, 0])
    return n / np.maximum(1e-12, np.linalg.norm(n, axis=1))[:, None]


def _areas(low):
    return 0.5 * np.linalg.norm(np.cross(low[:, 1] - low[:, 0], low[:, 2] - low[:, 0]), axis=1)


def _bake_tone(low, cols, o):
    """形状批的色阶：v = 反照率亮度（按分位数拉开）和朝光程度的混合；面积占比最高的 hot 一档 → 1（亮面，着色器里按实例的亮芯量往白混），
    最低的 dark 一档 → 0（暗边），其余 0.26–0.74（着色器里 × (1 + (t − 0.5) × 1.6) 的明暗）"""
    Y = cols @ np.array([0.2126, 0.7152, 0.0722])
    a, b = np.percentile(Y, 5), np.percentile(Y, 95)
    yn = np.clip((Y - a) / max(1e-6, b - a), 0, 1)
    ld = np.array(o.get('light', [0.6, 0.55, 0.35]), dtype=np.float64)
    ld /= np.linalg.norm(ld)
    lam = np.clip(_normals(low) @ ld, -1, 1) * 0.5 + 0.5
    wl = o.get('light_w', 0.6)
    v = wl * lam + (1 - wl) * yn
    ar = _areas(low)
    order = np.argsort(-v, kind='stable')
    cum = np.cumsum(ar[order]) / ar.sum()
    t = np.empty(len(v))
    hot, dark = o.get('hot', 0.18), o.get('dark', 0.2)
    rng = (v.min(), v.max())
    for rank, i in enumerate(order):
        if cum[rank] <= hot:
            t[i] = 1.0
        elif cum[rank] > 1 - dark:
            t[i] = 0.0
        else:
            t[i] = 0.26 + 0.48 * (v[i] - rng[0]) / max(1e-6, rng[1] - rng[0])
    return np.round(t, 3)


def _bake_shade(cols, o):
    Y = cols @ np.array([0.2126, 0.7152, 0.0722])
    a, b = np.percentile(Y, 5), np.percentile(Y, 95)
    yn = np.clip((Y - a) / max(1e-6, b - a), 0, 1)
    s0, s1 = o.get('shade', [0.8, 1.2])
    return np.round(s0 + (s1 - s0) * yn, 3)


def _bake_color(cols, o):
    """线性 RGB；grade：tint（每通道倍数）、gain、sat（围绕亮度）"""
    g = o.get('grade', {})
    c = cols * np.array(g.get('tint', [1, 1, 1]))
    Y = (c @ np.array([0.2126, 0.7152, 0.0722]))[:, None]
    c = Y + (c - Y) * g.get('sat', 1.0)
    return np.round(np.clip(c * g.get('gain', 1.0), 0, 1), 4)


def _decimate_to(me, target, key):
    """减面到 target 以内：importer._decimate 一次最多修 4 轮比例，开口多的件（按颜色拆开的半块）常常还超；超了就按实测把目标往下压再来（最多 8 次，确定性）"""
    t = target
    for _ in range(8):
        dl = {}
        lm = importer._decimate(me, t, dl, 'decimate')
        n = sum(len(p.vertices) - 2 for p in lm.polygons)
        if n <= target:
            return lm, dl
        if _ == 2:
            # Collapse 卡住了（这种硬边面板件常见）：在它的结果上按角度合并共面的面（limited dissolve）再三角化，角度二分到刚好不超预算
            bm0 = bmesh.new()
            bm0.from_mesh(lm)
            def at(ang):
                b = bm0.copy()
                bmesh.ops.dissolve_limit(b, angle_limit=ang, verts=list(b.verts), edges=list(b.edges))
                bmesh.ops.triangulate(b, faces=list(b.faces), quad_method='BEAUTY', ngon_method='BEAUTY')
                return b
            a0, a1 = math.radians(0.5), math.radians(50)
            for _k in range(24):
                am = (a0 + a1) / 2
                b = at(am)
                m = len(b.faces)
                b.free()
                if m > target:
                    a0 = am
                else:
                    a1 = am
            b = at(a1)
            if len(b.faces) <= target:
                out_me = bpy.data.meshes.new('pc_planar')
                b.to_mesh(out_me)
                b.free()
                bm0.free()
                bpy.data.meshes.remove(lm)
                dl['planar_deg'] = round(math.degrees(a1), 3)
                print('CA_PIECE_PLANAR', key, 'collapse', n, '->', len(out_me.polygons), 'angle', dl['planar_deg'], flush=True)
                return out_me, dl
            b.free()
            bm0.free()
        bpy.data.meshes.remove(lm)
        t = max(4, int(t * target / n * 0.97))
    raise RuntimeError(key + '：减面到 %d 以内没成功（最后 %d）' % (target, n))


def _presplit(o, hb, hi_uv, px, P, fitlog, log, out, stats):
    """按颜色拆成两块再分别减面（炮台：暗铁的身子 / 余烬色的镜片和面板）。减完再拆的话，一百多个面的大面把小块的颜色平均掉了，镜片和面板会消失。
    TRELLIS 的源模型常是内外两层壳：直接减面会把两层压成重叠的面，减不下去。所以先体素重建（voxel 米）成一层封闭的外表面，
    每个面按离它最近的原面判暖色（R > k·B 且 R > min，线性），再拆成两块各自减面。
    presplit = {key: 暖色那块的 key, tris: 它的预算, k / min: 暖色判据, voxel: 体素边长（米）, muzzle: 记炮口位置（最靠前的暖色面中心，取前 muzzle 米以内）}"""
    ps = o['presplit']
    hb.faces.ensure_lookup_table()
    warm_hi = []
    for i, f in enumerate(hb.faces):
        uv = sum(hi_uv[i]) / len(hi_uv[i])
        c = importer.s2l(importer._sample(px, uv[None, :])[0].astype(np.float64))
        warm_hi.append(bool(c[0] > ps.get('k', 1.6) * c[2] and c[0] > ps.get('min', 0.12)))
    hue_hi = []
    if ps.get('hue'):  # 按色相分四类：蓝光 / 铜 / 黄铜 / 暗铁（规则里用 hue 选）
        for i, f in enumerate(hb.faces):
            uv = sum(hi_uv[i]) / len(hi_uv[i])
            c = importer.s2l(importer._sample(px, uv[None, :])[0].astype(np.float64))
            hue_hi.append('blue' if c[2] > 1.5 * c[0] and c[2] > 0.25 else 'copper' if c[0] > 2.2 * c[2] and c[0] > 1.9 * c[1] and c[0] > 0.12 else 'brass' if c[0] > 1.9 * c[2] and c[0] > 0.09 else 'iron')
    # 体素重建整件
    mv = bpy.data.meshes.new('pc_vox')
    hb.to_mesh(mv)
    ob = bpy.data.objects.new('pc_vox', mv)
    bpy.context.scene.collection.objects.link(ob)
    md = ob.modifiers.new('vox', 'REMESH')
    md.mode = 'VOXEL'
    md.voxel_size = ps.get('voxel', 0.012)
    for q in bpy.context.scene.objects:
        q.select_set(q is ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier='vox')
    bpy.data.objects.remove(ob)
    vb = bmesh.new()
    vb.from_mesh(mv)
    bpy.data.meshes.remove(mv)
    bmesh.ops.triangulate(vb, faces=list(vb.faces), quad_method='FIXED', ngon_method='EAR_CLIP')
    isl = importer._islands(vb)
    big = max(isl, key=len)
    drop = [f for g in isl if g is not big and len(g) < ps.get('min_island', 0.01) * len(vb.faces) for f in g]
    if drop:
        bmesh.ops.delete(vb, geom=drop, context='FACES')
        bmesh.ops.delete(vb, geom=[v for v in vb.verts if not v.link_faces], context='VERTS')
    bvh = BVHTree.FromBMesh(hb)
    vb.faces.ensure_lookup_table()
    warm = [warm_hi[bvh.find_nearest(f.calc_center_median())[2]] for f in vb.faces]
    print('CA_PIECE_VOX', o['key'], 'faces', len(vb.faces), 'islands', len(isl), 'dropped', len(drop), 'warm', sum(warm), flush=True)
    if ps.get('parts'):
        if hue_hi:
            warm = _smooth_tags(vb, [hue_hi[bvh.find_nearest(f.calc_center_median())[2]] for f in vb.faces], 12)
        return _parts(o, ps, vb, warm, hb, hi_uv, px, P, fitlog, log, out, stats)
    # split_y：暗色那块再按高度拆成上下两块（各自一个形状、各自的预算：炮台的炮座 + 腿 / 炮头 + 炮管），面多一倍、棱更利落
    ymax = max(v.co.y for v in vb.verts)
    hi_part = [f.calc_center_median().y > ps['split_y'] * ymax for f in vb.faces] if ps.get('split_y') else [False] * len(vb.faces)
    parts = [(o['key'], lambda i: not warm[i] and not hi_part[i], o['tris'], False)]
    if ps.get('split_y'):
        parts.append((ps['upper_key'], lambda i: not warm[i] and hi_part[i], ps['upper_tris'], False))
    parts.append((ps['key'], lambda i: warm[i], ps['tris'], True))
    for key, sel, target, want in parts:
        pb = vb.copy()
        pb.faces.ensure_lookup_table()
        bmesh.ops.delete(pb, geom=[pb.faces[i] for i in range(len(warm)) if not sel(i)], context='FACES')
        bmesh.ops.delete(pb, geom=[v for v in pb.verts if not v.link_faces], context='VERTS')
        mp = bpy.data.meshes.new('pc_part')
        pb.to_mesh(mp)
        pb.free()
        lm, dl = _decimate_to(mp, target, key)
        low = np.array([[tuple(lm.vertices[i].co) for i in p.vertices] for p in lm.polygons if len(p.vertices) == 3], dtype=np.float64)
        low = low[_areas(low) > 1e-9]
        cols = _face_colors(low, hb, hi_uv, px)
        rec = dict(p=[round(float(x), 4) for x in low.reshape(-1)], t=[float(x) for x in _bake_tone(low, cols, o)], src=P['id'])
        if want and ps.get('muzzle'):
            ctr = low.mean(axis=1)
            up = ctr[ctr[:, 1] > 0.5 * low[:, :, 1].max()]
            zmax = up[:, 2].max()
            rec['muzzle'] = [round(float(x), 4) for x in up[up[:, 2] > zmax - ps['muzzle']].mean(axis=0)]
            print('CA_PIECE_MUZZLE', key, rec['muzzle'], flush=True)
        out[key] = rec
        Pf = low.reshape(-1, 3)
        stats[key] = dict(src=P['source']['name'], tris=len(low), target=target, bake='tone', fit=o['fit'], scale=fitlog, presplit=dict(warm=want, decimate=dl),
                          lo=[round(float(x), 3) for x in Pf.min(axis=0)], hi=[round(float(x), 3) for x in Pf.max(axis=0)], clean=log)
        print('CA_PIECE ' + json.dumps(dict(key=key, **stats[key]), ensure_ascii=False), flush=True)
        bpy.data.meshes.remove(lm)
        bpy.data.meshes.remove(mp)
    vb.free()


def _smooth_tags(bm, tags, rounds):
    """按相邻面多数票抹平零星的色相判错（贴图上的噪点会把一大块切出碎渣）；平票时保持原样。确定性：同步更新"""
    bm.faces.index_update()
    nb = [[g.index for e in f.edges for g in e.link_faces if g is not f] for f in bm.faces]
    for _ in range(rounds):
        new = list(tags)
        for i, ns in enumerate(nb):
            c = {}
            for j in ns:
                c[tags[j]] = c.get(tags[j], 0) + 1
            for k in sorted(c):
                if c[k] >= 2 and c[k] > c.get(tags[i], 0):
                    new[i] = k
                    break
        tags = new
    return tags


def _island_hulls(pb, r, key):
    """一块里每个连着的岛各取凸包，再按同一个角度合并棱面，二分到总面数不超预算（硬边机械件：直接减面会成一团疙瘩，凸包是利落的大平面）。
    cut_y：先按这些高度把面分开（腿和盘子连着，要分成各自的凸包）；island_min：比最大的岛小这么多（比例）的碎渣不要；y_clip：高过这条线的点压到线上（铜边的盘面要低过暗铁台面）；
    inset：往里收这么多米（被别的件包着的那一层，免得两层面重叠着闪）"""
    if r.get('cut_y'):
        for y in r['cut_y']:
            geom = list(pb.verts) + list(pb.edges) + list(pb.faces)
            res = bmesh.ops.bisect_plane(pb, geom=geom, plane_co=(0, y, 0), plane_no=(0, 1, 0))
            bmesh.ops.split_edges(pb, edges=[e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)])
    isl = importer._islands(pb)
    big = max(len(g) for g in isl)
    sets = []
    for g in isl:
        if len(g) >= r.get('island_min', 0.05) * big:
            yc = r.get('y_clip', 1e9)
            sets.append(sorted({(round(v.co.x, 5), round(min(v.co.y, yc), 5), round(v.co.z, 5)) for f in g for v in f.verts}))
    sets.sort()

    def at(ang):
        o = []
        for pts in sets:
            cb = bmesh.new()
            for q in pts:
                cb.verts.new(q)
            res = bmesh.ops.convex_hull(cb, input=list(cb.verts), use_existing_faces=False)
            keep = set(g for g in res['geom'] if isinstance(g, bmesh.types.BMFace))
            bmesh.ops.delete(cb, geom=[f for f in cb.faces if f not in keep], context='FACES')
            wire = [e for e in cb.edges if not e.link_faces]
            if wire:
                bmesh.ops.delete(cb, geom=wire, context='EDGES')
            loose = [v for v in cb.verts if not v.link_faces]
            if loose:
                bmesh.ops.delete(cb, geom=loose, context='VERTS')
            bmesh.ops.dissolve_limit(cb, angle_limit=ang, verts=list(cb.verts), edges=list(cb.edges))
            if r.get('inset'):
                cb.normal_update()
                for v, n in [(v, v.normal.copy()) for v in cb.verts]:
                    v.co -= n * r['inset']
            bmesh.ops.triangulate(cb, faces=list(cb.faces), quad_method='BEAUTY', ngon_method='BEAUTY')
            o.append(cb)
        return o
    a0, a1 = math.radians(0.5), math.radians(60)
    for _ in range(18):
        am = (a0 + a1) / 2
        cbs = at(am)
        n = sum(len(c.faces) for c in cbs)
        for c in cbs:
            c.free()
        if n > r['tris']:
            a0 = am
        else:
            a1 = am
    V, F = [], []
    for c in at(a1):
        b = len(V)
        c.verts.index_update()
        V += [tuple(v.co) for v in c.verts]
        F += [tuple(b + v.index for v in f.verts) for f in c.faces]
        c.free()
    me = bpy.data.meshes.new('pc_hulls')
    me.from_pydata(V, [], F)
    print('CA_PIECE_HULLS', key, 'islands', len(sets), 'tris', len(F), 'deg', round(math.degrees(a1), 2), flush=True)
    return me, dict(hull_islands=len(sets), hull_deg=round(math.degrees(a1), 3))


def _parts(o, ps, vb, warm, hb, hi_uv, px, P, fitlog, log, out, stats):
    """presplit.parts：按规则把体素重建后的外表面分成几块，每块一个形状、各自的预算。规则按顺序匹配，第一个对上的算数：
    y_min / y_max（占总高的比例）、z_min / z_max（占最前端 z 的比例，炮管朝 +z）、ax_min / ax_max（|x| 占最宽处的比例）、warm（反照率偏暖 / 不暖）、hue（presplit.hue 打开时：blue / copper / brass / iron 里的哪几类）；
    key 为 null 的规则是删掉（炮头两侧的凸耳，免得读成耳朵）。fill：删过面的块补洞；muzzle：这一块最靠前的面中心记成炮口"""
    vb.faces.ensure_lookup_table()
    C = [f.calc_center_median() for f in vb.faces]
    ymax = max(c.y for c in C)
    zmax = max(c.z for c in C)
    axm = max(abs(c.x) for c in C)
    assign = []
    for i, c in enumerate(C):
        k = '__none'
        for r in ps['parts']:
            if c.y < r.get('y_min', -9) * ymax or c.y >= r.get('y_max', 9) * ymax:
                continue
            if c.z < r.get('z_min', -9) * zmax or c.z > r.get('z_max', 9) * zmax or abs(c.x) > r.get('ax_max', 9) * axm or abs(c.x) < r.get('ax_min', -1) * axm:
                continue
            if 'warm' in r and bool(r['warm']) != warm[i]:
                continue
            if 'hue' in r and warm[i] not in r['hue']:
                continue
            k = r['key']
            break
        assign.append(k)
    for r in ps['parts']:
        key = r['key']
        if key is None:
            continue
        pb = vb.copy()
        pb.faces.ensure_lookup_table()
        bmesh.ops.delete(pb, geom=[pb.faces[i] for i in range(len(assign)) if assign[i] != key], context='FACES')
        bmesh.ops.delete(pb, geom=[v for v in pb.verts if not v.link_faces], context='VERTS')
        if r.get('fill'):
            bmesh.ops.holes_fill(pb, edges=[e for e in pb.edges if e.is_boundary], sides=r.get('fill_sides', 300))
            bmesh.ops.triangulate(pb, faces=list(pb.faces), quad_method='FIXED', ngon_method='EAR_CLIP')
        mp = bpy.data.meshes.new('pc_part')
        pb.to_mesh(mp)
        nhi = len(pb.faces)
        hulls = _island_hulls(pb, r, key) if r.get('hulls') else None
        pb.free()
        lm, dl = hulls if hulls else _decimate_to(mp, r['tris'], key)
        low = np.array([[tuple(lm.vertices[i].co) for i in p.vertices] for p in lm.polygons if len(p.vertices) == 3], dtype=np.float64)
        low = low[_areas(low) > 1e-9]
        cols = _face_colors(low, hb, hi_uv, px)
        rec = dict(p=[round(float(x), 4) for x in low.reshape(-1)], t=[float(x) for x in _bake_tone(low, cols, dict(o, **r.get('tone', {})))], src=P['id'])
        if r.get('muzzle'):
            ctr = low.mean(axis=1)
            zm = ctr[:, 2].max()
            rec['muzzle'] = [round(float(x), 4) for x in ctr[ctr[:, 2] > zm - r['muzzle']].mean(axis=0)]
            rec['z0'] = round(float(low[:, :, 2].min()), 4)  # 炮管根部（最靠后的 z）：游戏端沿炮管拉长时根部不动
            print('CA_PIECE_MUZZLE', key, rec['muzzle'], flush=True)
        out[key] = rec
        Pf = low.reshape(-1, 3)
        stats[key] = dict(src=P['source']['name'], tris=len(low), target=r['tris'], bake='tone', fit=o['fit'], scale=fitlog, part=dict(rule={k: v for k, v in r.items() if k != 'tone'}, hi_faces=nhi, decimate=dl),
                          lo=[round(float(x), 3) for x in Pf.min(axis=0)], hi=[round(float(x), 3) for x in Pf.max(axis=0)], clean=log)
        print('CA_PIECE ' + json.dumps(dict(key=key, tris=len(low), hi_faces=nhi, lo=stats[key]['lo'], hi=stats[key]['hi']), ensure_ascii=False), flush=True)
        bpy.data.meshes.remove(lm)
        bpy.data.meshes.remove(mp)
    print('CA_PIECE_PARTS', {k: assign.count(k) for k in set(assign)}, flush=True)
    vb.free()


def process(prov_rel, out, stats):
    P = importer.load_prov(dict(prov=prov_rel))
    spec = P['processing']
    src = importer.source_path(dict(prov=prov_rel))
    with open(src, 'rb') as fh:
        sha = hashlib.sha256(fh.read()).hexdigest()
    if sha != P['source']['sha256']:
        raise RuntimeError(prov_rel + '：源 GLB 的 sha256 和来源记录不一样')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obs = importer._import(src)
    bm = bmesh.new()
    mats = []
    for o in obs:
        me = o.data
        tmp = bmesh.new()
        tmp.from_mesh(me)
        tmp.transform(o.matrix_world)
        tmp.to_mesh(me)
        tmp.free()
        bm.from_mesh(me)
        mats.extend(m for m in me.materials if m not in mats)
    px, fac = importer._albedo_of(mats[0])
    px = px * np.array(fac, dtype=np.float32)
    bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='FIXED', ngon_method='EAR_CLIP')
    log = {}
    importer._clean(bm, spec, log)
    log['cut_faces'] = _cut(bm, spec)
    rx, ry, rz = [math.radians(a) for a in spec.get('rot_deg', [0, 0, 0])]
    bmesh.ops.transform(bm, matrix=Euler((rx, ry, rz), 'XYZ').to_matrix().to_4x4(), verts=list(bm.verts))
    if spec.get('pca'):
        _pca_align(bm)
    if spec.get('plate'):
        _plate_align(bm, px, spec['plate'])
    _to_three(bm)
    for o in obs:
        bpy.data.objects.remove(o)
    base = bm  # 整理后的高模（three 坐标、还没按输出件缩放）
    for o in spec['outputs']:
        hb = base.copy()
        if o.get('rot_deg'):  # 输出件自己的转向（three 坐标，XYZ 欧拉，度）：例如长轴从 +y 转到 +z
            rx, ry, rz = [math.radians(x) for x in o['rot_deg']]
            bmesh.ops.transform(hb, matrix=Euler((rx, ry, rz), 'XYZ').to_matrix().to_4x4(), verts=list(hb.verts))
        fitlog = _fit(hb, o['fit'])
        hb.faces.ensure_lookup_table()
        uvl = hb.loops.layers.uv.active
        hi_uv = []
        for f in hb.faces:
            t = [np.array(tuple(l[uvl].uv), dtype=np.float64) for l in f.loops]
            for u in t:
                u[1] = 1.0 - u[1]  # Blender 的 v 朝上 → glTF 的 v 朝下（和 _albedo_of 的行序一致）
            hi_uv.append(t)
        if o.get('presplit'):
            _presplit(o, hb, hi_uv, px, P, fitlog, log, out, stats)
            hb.free()
            continue
        me = bpy.data.meshes.new('pc_src')
        dec_target, hull_deg = o['tris'], None
        if o.get('hull'):
            # 凸包再按角度合并棱面：冰晶 / 冰棱这类本来就是凸的件，凸包的面是平的大棱面（硬棱、利落），直接从 2 万面的软网格减面会成一团疙瘩。
            # 合并角度二分到三角形数刚好不超预算（固定 24 轮，确定性）；取色仍按低模的面去整理后的高模上找最近点
            # clip（埋进地里的件）：只取 y ≥ 0 的顶点和穿过 y = 0 的边的交点再取凸包，地下那截不留（斜插时不会从另一边冒出来），面全用在露出来的部分
            pts = [tuple(v.co) for v in hb.verts if not o['fit'].get('clip') or v.co.y >= 0]
            if o['fit'].get('clip'):
                for e in hb.edges:
                    a, b = e.verts[0].co, e.verts[1].co
                    if (a.y < 0) != (b.y < 0):
                        t = a.y / (a.y - b.y)
                        pts.append((a.x + (b.x - a.x) * t, 0.0, a.z + (b.z - a.z) * t))

            def hull_at(ang):
                cb = bmesh.new()
                for q in pts:
                    cb.verts.new(q)
                res = bmesh.ops.convex_hull(cb, input=list(cb.verts), use_existing_faces=False)
                keep = set(g for g in res['geom'] if isinstance(g, bmesh.types.BMFace))
                bmesh.ops.delete(cb, geom=[f for f in cb.faces if f not in keep], context='FACES')
                wire = [e for e in cb.edges if not e.link_faces]  # 原网格留下的线边：不删的话合并 / 减面都动不了
                if wire:
                    bmesh.ops.delete(cb, geom=wire, context='EDGES')
                loose = [v for v in cb.verts if not v.link_faces]
                if loose:
                    bmesh.ops.delete(cb, geom=loose, context='VERTS')
                bmesh.ops.dissolve_limit(cb, angle_limit=ang, verts=list(cb.verts), edges=list(cb.edges))
                bmesh.ops.triangulate(cb, faces=list(cb.faces), quad_method='BEAUTY', ngon_method='BEAUTY')
                return cb
            a0, a1 = math.radians(0.5), math.radians(60)
            for _ in range(24):
                am = (a0 + a1) / 2
                cb = hull_at(am)
                n = len(cb.faces)
                cb.free()
                if n > o['tris']:
                    a0 = am
                else:
                    a1 = am
            cb = hull_at(a1)
            print('CA_PIECE_HULL', o['key'], len(cb.faces), sum(len(f.verts) - 2 for f in cb.faces), round(math.degrees(a1), 3), flush=True)
            cb.to_mesh(me)
            cb.free()
            dec_target = 10 ** 6  # 已经在预算内：下面的减面不再动它
            hull_deg = round(math.degrees(a1), 3)
        else:
            hb.to_mesh(me)
        dlog = {}
        low_me = importer._decimate(me, dec_target, dlog, 'decimate')
        low = np.array([[tuple(low_me.vertices[i].co) for i in p.vertices] for p in low_me.polygons if len(p.vertices) == 3], dtype=np.float64)
        ar = _areas(low)
        low = low[ar > 1e-9]
        cols = _face_colors(low, hb, hi_uv, px)
        rec = dict(p=[round(float(x), 4) for x in low.reshape(-1)])
        if o['bake'] == 'tone':
            rec['t'] = [float(x) for x in _bake_tone(low, cols, o)]
        elif o['bake'] == 'shade':
            rec['s'] = [float(x) for x in _bake_shade(cols, o)]
        else:
            rec['c'] = [float(x) for x in _bake_color(cols, o).reshape(-1)]
        rec['src'] = P['id']
        if o.get('split'):
            # 一件拆成两个（形状批里一个实例只有一种颜色）：面的重心 y 低于 at 的给 below 那个 key（雷桩的底座），其余留给 key（晶柱）
            sp = o['split']
            cy = low[:, :, 1].mean(axis=1)
            if sp.get('by') == 'warm':
                # 按颜色拆：反照率偏暖（R > k·B 且够亮）的面给 below 那个 key（炮台的余烬色镜片 / 面板），其余留给 key（暗铁的身子）
                sel = (cols[:, 0] > sp.get('k', 1.6) * cols[:, 2]) & (cols[:, 0] > sp.get('min', 0.12))
            else:
                sel = cy < sp['at']
            for key, m in ((sp['below'], sel), (o['key'], ~sel)):
                r2 = dict(src=P['id'], p=[round(float(x), 4) for x in low[m].reshape(-1)])
                for f in ('t', 's'):
                    if f in rec:
                        r2[f] = [x for x, k in zip(rec[f], m) if k]
                if 'c' in rec:
                    r2['c'] = [round(float(x), 4) for x in np.array(rec['c']).reshape(-1, 3)[m].reshape(-1)]
                if sp.get('muzzle') and key == sp['below']:
                    # 炮口：拆出来的暖色面里最靠前（+z）的那一片镜片的中心（游戏端从这里起射线）
                    ctr = low[m].mean(axis=1)
                    zmax = ctr[:, 2].max()
                    front = ctr[(ctr[:, 2] > zmax - sp['muzzle']) & (ctr[:, 1] > 0.5 * low[:, :, 1].max())]
                    r2['muzzle'] = [round(float(x), 4) for x in front.mean(axis=0)]
                    print('CA_PIECE_MUZZLE', key, r2['muzzle'], flush=True)
                out[key] = r2
                print('CA_PIECE_SPLIT', key, int(m.sum()), flush=True)
        else:
            out[o['key']] = rec
        Pf = low.reshape(-1, 3)
        stats[o['key']] = dict(src=P['source']['name'], tris=len(low), target=o['tris'], bake=o['bake'], fit=o['fit'], scale=fitlog, hull_deg=hull_deg,
                               lo=[round(float(x), 3) for x in Pf.min(axis=0)], hi=[round(float(x), 3) for x in Pf.max(axis=0)], clean=log)
        print('CA_PIECE ' + json.dumps(dict(key=o['key'], **stats[o['key']]), ensure_ascii=False), flush=True)
        bpy.data.meshes.remove(low_me)
        bpy.data.meshes.remove(me)
        hb.free()
    bm.free()


def main():
    a = argv()
    with open(os.path.join(ROOT, 'art', 'ai', 'pieces.json'), encoding='utf-8') as fh:
        lst = json.load(fh)
    outp = os.path.join(ROOT, a.get('out', 'js/assets/skill-pieces.js'))
    out, stats = {}, {}
    missing = [p for p in lst['provenance'] if importer.source_state(dict(prov=p)) != 'ok']
    if missing:
        # 源文件不在这台机器上：保留已提交的 skill-pieces.js（和布景件一样）
        print('CA_PIECE 源文件不在（' + ', '.join(missing) + '），保留已提交的 ' + os.path.relpath(outp, ROOT), flush=True)
        return
    only = a.get('only')  # --only 来源记录的 id 片段（逗号分隔）：只处理这几件，写到 --out 指定的地方（调参用，不覆盖正式输出）
    for p in lst['provenance']:
        if only and not any(k in p for k in only.split(',')):
            continue
        process(p, out, stats)
    keys = sorted(out)
    body = ',\n'.join('  ' + json.dumps(k) + ': ' + json.dumps(out[k], separators=(',', ':')) for k in keys)
    txt = ('// 由 art/ai/pieces.py 生成（ai3d-skills），不要手改。AI 生成的技能件：p = 三角形顶点（three 坐标，每面 3 个点），\n'
           '// t = 形状批色阶（每面）/ s = 刻式件明暗倍数（每面）/ c = 投射物零件的线性 RGB（每面）。来源记录见 src 对应的 assets/ai/skill-*/provenance.json\n'
           'window.CA_SKILL_PIECES = {\n' + body + '\n};\n')
    with open(outp, 'w', encoding='utf-8') as fh:
        fh.write(txt)
    if a.get('stats'):
        with open(a['stats'], 'w', encoding='utf-8') as fh:
            json.dump(stats, fh, ensure_ascii=False, indent=1)
    print('CA_PIECE 写出 %s（%d 件，%d 字节）' % (os.path.relpath(outp, ROOT), len(keys), len(txt.encode('utf-8'))), flush=True)


if __name__ == '__main__':
    main()
